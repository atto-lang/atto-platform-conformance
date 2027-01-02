"""Single-writer transactional oracle for fixed outputs, separate from signal batch.

Every callback is a trusted deterministic scalar function. The harness can pause
inside one to inspect the committed snapshot. This does not sandbox Python.
"""
import heapq
import inspect
import random
import re
import unittest
from dataclasses import dataclass
from types import MappingProxyType

MAX_EPOCH = (1 << 64) - 1
MAX_NODES = 256
MAX_EDGES = 1024


def identifier(name):
    if type(name) is not str or not re.fullmatch(r"[a-z][a-z0-9_]{0,127}", name):
        raise ValueError("invalid graph name")
    return name


def scalar(value):
    if type(value) is not int:
        raise TypeError("expected an i64")
    if not -(1 << 63) <= value < (1 << 63):
        raise OverflowError("i64 overflow")
    return value


@dataclass(frozen=True, slots=True)
class Delay:
    name: str
    seed: int


@dataclass(frozen=True, slots=True)
class Snapshot:
    epoch: int
    values: MappingProxyType
    versions: MappingProxyType
    batch: tuple | None


def schedule(inputs, nodes):
    """Stable Kahn order. Delayed edges still require a real source."""
    targets = {}
    edge_count = 0
    for name, deps, fn in nodes:
        if len(inputs) + len(targets) >= MAX_NODES:
            raise ValueError("node limit")
        if identifier(name) in inputs or name in targets:
            raise ValueError("duplicate node")
        if not callable(fn) or type(deps) not in (tuple, list):
            raise TypeError("invalid node")
        edge_count += len(deps)
        if edge_count > MAX_EDGES:
            raise ValueError("edge limit")
        try:
            inspect.signature(fn).bind(*([0] * len(deps)))
        except (TypeError, ValueError) as exc:
            raise TypeError("unknown or incompatible callback signature") from exc
        targets[name] = (tuple(deps), fn)

    users = {name: [] for name in targets}
    degree = {}
    for name, (deps, _) in targets.items():
        immediate = set()
        for dep in deps:
            delayed = type(dep) is Delay
            if delayed:
                scalar(dep.seed)
            key = identifier(dep.name if delayed else dep)
            if key not in inputs and key not in targets:
                raise ValueError("unknown dependency: " + key)
            if not delayed and key in targets:
                immediate.add(key)
        degree[name] = len(immediate)
        for key in immediate:
            users[key].append(name)
    ready = [name for name, count in degree.items() if not count]
    heapq.heapify(ready)
    ordered = []
    while ready:
        name = heapq.heappop(ready)
        ordered.append((name, *targets[name]))
        for user in users[name]:
            degree[user] -= 1
            if not degree[user]:
                heapq.heappush(ready, user)
    if len(ordered) != len(targets):
        raise ValueError("instantaneous cycle")
    return tuple(ordered)


class Graph:
    def __init__(self, inputs, nodes, outputs=None):
        if type(inputs) is not dict or not 0 < len(inputs) <= MAX_NODES:
            raise ValueError("invalid input count")
        sources = {identifier(k): scalar(v) for k, v in inputs.items()}
        self._sources = frozenset(sources)
        self._plan = schedule(sources, nodes)
        names = set(sources).union(name for name, _, _ in self._plan)
        if outputs is None:
            outputs = sorted(names)
        if type(outputs) not in (list, tuple) or not 0 < len(outputs) <= len(names):
            raise ValueError("invalid outputs")
        self._outputs = tuple(identifier(name) for name in outputs)
        if len(set(self._outputs)) != len(outputs) or not names.issuperset(outputs):
            raise ValueError("duplicate or unknown output")
        self._busy = False
        self._committed = self._evaluate(sources, None)

    @property
    def snapshot(self):
        return self._committed

    def _evaluate(self, candidate, old, budget=MAX_NODES, cancelled=None):
        def resolve(dep):
            if type(dep) is Delay:
                return dep.seed if old is None else old.values[dep.name]
            return candidate[dep]

        versions = {}

        def version(name):
            counter = 0 if old is None else old.versions[name] + (candidate[name] != old.values[name])
            if counter > MAX_EPOCH:
                raise OverflowError("version exhausted")
            versions[name] = counter

        for key in sorted(candidate):
            version(key)
        for name, deps, fn in self._plan:
            if cancelled is not None and cancelled():
                raise InterruptedError("cancelled")
            if not budget:
                raise TimeoutError("node budget")
            budget -= 1
            candidate[name] = scalar(fn(*(resolve(d) for d in deps)))
            version(name)
        batch = None if old is None else tuple(candidate[k] for k in self._outputs)
        return Snapshot(0 if old is None else old.epoch + 1, MappingProxyType(candidate),
                        MappingProxyType(versions), batch)

    def update(self, changes, *, budget=MAX_NODES, cancelled=None):
        if self._busy:
            raise RuntimeError("reentrant update")
        if type(budget) is not int or not 0 <= budget <= MAX_NODES:
            raise ValueError("invalid node budget")
        old = self.snapshot
        if type(changes) is not dict or not changes or len(changes) > len(self._sources):
            raise ValueError("invalid update")
        if old.epoch >= MAX_EPOCH:
            raise OverflowError("epoch exhausted")
        candidate = {k: old.values[k] for k in self._sources}
        for k, v in changes.items():
            if identifier(k) not in self._sources:
                raise ValueError("unknown input")
            candidate[k] = scalar(v)
        self._busy = True
        try:
            result = self._evaluate(candidate, old, budget, cancelled)
            if cancelled is not None and cancelled():
                raise InterruptedError("cancelled")
            self._committed = result
            return result
        finally:
            self._busy = False


class Observed(Graph):
    """Record even transient assignments that a final-value assertion misses."""
    def __init__(self, *args):
        self.publications = []
        super().__init__(*args)

    def __setattr__(self, key, value):
        if key == "_committed" and hasattr(self, key):
            self.publications.append(value)
        super().__setattr__(key, value)


def diamond(graph=Observed):
    return graph({"a": 10}, [
        ("d", ["b", "c"], lambda b, c: b + c),
        ("c", ["a"], lambda a: 3 * a),
        ("b", ["a"], lambda a: 2 * a),
    ])


class Tests(unittest.TestCase):
    def test_diamond(self):
        g = diamond()
        for n, a in enumerate([20, *range(-20, 21)], 1):
            snap = g.update({"a": a})
            self.assertIs(snap, g.snapshot)
            self.assertEqual(snap.epoch, n)
            self.assertEqual(snap.values, dict(a=a, b=2*a, c=3*a, d=5*a))
        self.assertEqual([s.values["d"] for s in g.publications],
                         [100, *(5*a for a in range(-20, 21))])

    def test_read_inside_evaluation_and_reentrancy(self):
        reads = []

        def inspect(a):
            if a > 2:
                reads.append(g.snapshot)
                with self.assertRaisesRegex(RuntimeError, "reentrant"):
                    g.update({"a": 1})
            return 2 * a

        g = Observed({"a": 1}, [("b", ["a"], inspect), ("c", ["b"], inspect)])
        old = g.snapshot
        snap = g.update({"a": 3})
        self.assertEqual(reads, [old, old])
        self.assertEqual(g.publications, [snap])

    def test_multi_input_and_same_value(self):
        g = Observed({"a": 1, "b": 2}, [("c", ["a", "b"], lambda a, b: a+b)])
        self.assertEqual(g.update({"a": 10, "b": 20}).values["c"], 30)
        self.assertEqual(g.update({"a": 10}).epoch, 2)
        self.assertEqual(len(g.publications), 2)

    def test_rollback_and_delayed_retry(self):
        g = Observed({"a": 2}, [
            ("sum", [Delay("sum", 0), "a"], lambda p, a: p+a),
            ("z", ["sum", "a"], lambda s, a: s//a),
        ])
        old = g.snapshot
        with self.assertRaises(ZeroDivisionError):
            g.update({"a": 0})
        self.assertIs(g.snapshot, old)
        self.assertEqual(g.publications, [])
        self.assertEqual(g.update({"a": 5}).values["sum"], 7)
        self.assertEqual(g.snapshot.epoch, 1)
        self.assertEqual(len(g.publications), 1)

    def test_snapshot_copy(self):
        src = {"a": 2}
        g = Graph(src, [])
        src["a"] = 3
        before = g.snapshot
        with self.assertRaises(TypeError):
            before.values["a"] = 4
        g.update({"a": 5})
        self.assertEqual(before.values["a"], 2)
        for bad in (True, [], {"x": 1}, 2.0, None):
            with self.assertRaises(TypeError):
                g.update({"a": bad})
            with self.assertRaises(TypeError):
                Graph({"a": 1}, [("b", [], lambda: bad)])
            with self.assertRaises(TypeError):
                Graph({"a": bad}, [])

    def test_overflow_is_precommit(self):
        g = diamond()
        old = g.snapshot
        for value in (1 << 63, -(1 << 63)-1, (1 << 62)):
            with self.assertRaises(OverflowError):
                g.update({"a": value})
            self.assertIs(g.snapshot, old)
        self.assertFalse(g.publications)
        g._committed = Snapshot(MAX_EPOCH-1, old.values, old.versions, old.batch)
        self.assertEqual(g.update({"a": 1}).epoch, MAX_EPOCH)
        with self.assertRaises(OverflowError):
            g.update({"a": 2})
        self.assertEqual(g.snapshot.values["d"], 5)

    def test_version_exhaustion(self):
        g = diamond()
        old = g.snapshot
        counters = MappingProxyType(dict(old.versions, d=MAX_EPOCH))
        g._committed = Snapshot(0, old.values, counters, None)
        g.publications.clear()
        equal = g.update({"a": 10})
        with self.assertRaisesRegex(OverflowError, "version"):
            g.update({"a": 11})
        self.assertIs(g.snapshot, equal)
        self.assertEqual(g.publications, [equal])

    def test_invalid_graph(self):
        for error, nodes in [
            ("cycle", [("b", ["b"], lambda x=0: x)]),
            ("cycle", [("b", ["c"], lambda x=0: x), ("c", ["b"], lambda x=0: x)]),
            ("duplicate", [("a", [], lambda x=0: x)]),
            ("duplicate", [("b", [], lambda x=0: x), ("b", [], lambda x=0: x)]),
            ("unknown", [("b", ["no"], lambda x=0: x)]),
            ("unknown", [("b", [Delay("no", 1)], lambda x=0: x)]),
            ("edge limit", [("b", ["a"]*(MAX_EDGES+1), int)]),
            ("node limit", [("b"+str(i), [], lambda x=0: x) for i in range(MAX_NODES)]),
        ]:
            with self.assertRaisesRegex(ValueError, error):
                Graph({"a": 1}, nodes)

    def test_unknown_input(self):
        g = diamond()
        for changes in ({}, {"d": 2}, {"bad": 2}, {"a": 1, "b": 0}):
            with self.assertRaises(ValueError):
                g.update(changes)
        self.assertEqual(g.publications, [])

    def test_stable_order_and_repeated_operands(self):
        log = []
        g = Graph({"x": 1}, [
            ("z", ["a", "a"], lambda x, y: x+y),
            ("b", [], lambda: log.append("b") or 2),
            ("a", [], lambda: log.append("a") or 3),
        ])
        self.assertEqual(log, ["a", "b"])
        self.assertEqual(g.snapshot.values["z"], 6)

    def test_spec_example(self):
        g = Observed({"a": 1, "x": 0}, [
            ("b", ["a"], lambda a: a+1),
            ("c", ["a"], lambda a: a*2),
            ("d", ["b", "c"], lambda b, c: b+c),
            ("s", [Delay("s", 0), "d", "x"], lambda p, d, x: scalar(p+d)+x),
        ], ["d", "s"])
        self.assertIsNone(g.snapshot.batch)
        self.assertEqual(g.snapshot.values["s"], 4)
        before = g.update({"x": 3, "a": 2})
        self.assertEqual(before.batch, (7, 14))
        with self.assertRaises(OverflowError):
            g.update({"a": MAX_EPOCH//2})
        self.assertIs(g.snapshot, before)
        after = g.update({"a": 2})
        self.assertEqual(after.batch, (7, 24))
        self.assertEqual(after.versions, dict(a=1, x=1, b=1, c=1, d=1, s=2))
        self.assertEqual(g.publications, [before, after])

    def test_cancel_and_budget(self):
        g = diamond()
        old = g.snapshot
        for stop in range(4):
            ticks = iter(range(4))
            with self.assertRaises(InterruptedError):
                g.update({"a": 20}, cancelled=lambda: next(ticks) == stop)
            self.assertIs(g.snapshot, old)
        with self.assertRaises(TimeoutError):
            g.update({"a": 20}, budget=2)
        self.assertFalse(g.publications)
        self.assertEqual(g.update({"a": 20}, budget=3).epoch, 1)

    def test_validate_before_invocation(self):
        calls = []
        nodes = [("a", [], lambda: calls.append(1) or 0)]
        with self.assertRaises(TypeError):
            Graph({"x": 1}, nodes + [("b", ["x"], lambda: 3)])
        for outputs in ([], ["a", "a"], ["z"]):
            with self.assertRaises(ValueError):
                Graph({"x": 1}, nodes, outputs)
        self.assertFalse(calls)

    def test_generated_dags(self):
        rng = random.Random(1197)
        for _ in range(100):
            coeff = {"x": 1}
            nodes = []
            for j in range(24):
                a, b = rng.choices(list(coeff), k=2)
                name = "n" + str(j)
                coeff[name] = coeff[a] + coeff[b]
                nodes.append((name, [a, b], lambda x, y: x+y))
            rng.shuffle(nodes)
            g = Observed({"x": 0}, nodes)
            for x in (-7, 0, 11):
                self.assertEqual(g.update({"x": x}).values,
                                 {name: k*x for name, k in coeff.items()})
            self.assertEqual(len(g.publications), 3)


if __name__ == "__main__":
    unittest.main()
