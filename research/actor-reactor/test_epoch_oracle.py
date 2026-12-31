"""Experimental sequential oracle, not an Atto runtime or concurrency proof."""
import unittest

class Graph:
    def __init__(self, inputs, nodes):
        self.inputs = dict(inputs)
        self.nodes = tuple((name, tuple(deps), fn) for name, deps, fn in nodes)
        known = set(inputs)
        for name, deps, fn in self.nodes:
            if name in known or not set(deps) <= known:
                raise ValueError("duplicate, cycle or non-topological dependency")
            known.add(name)
        self.epoch = 0
        self.values = self._evaluate(self.inputs)

    def _evaluate(self, inputs):
        values = dict(inputs)
        for name, deps, fn in self.nodes:
            values[name] = fn(*(values[d] for d in deps))
        return values

    def update(self, changes):
        if not changes.keys() <= self.inputs.keys():
            raise ValueError("unknown input")
        candidate = self.inputs | changes
        values = self._evaluate(candidate)
        self.inputs, self.values, self.epoch = candidate, values, self.epoch + 1
        return self.epoch, dict(values)

class Tests(unittest.TestCase):
    def test_diamond(self):
        g = Graph({"a":10}, [("b",["a"],lambda a:a*2),
            ("c",["a"],lambda a:a*3),("d",["b","c"],lambda b,c:b+c)])
        for a in range(-20,21):
            epoch, v = g.update({"a":a})
            self.assertEqual(v["d"],5*a)
            self.assertEqual(epoch,a+21)

    def test_multi_input(self):
        g = Graph({"a":1,"b":2}, [("c",["a","b"],lambda a,b:a+b)])
        self.assertEqual(g.update({"a":10,"b":20}),(1,{"a":10,"b":20,"c":30}))

    def test_rollback(self):
        g = Graph({"a":2}, [("b",["a"],lambda a:10//a)])
        with self.assertRaises(ZeroDivisionError):
            g.update({"a":0})
        self.assertEqual((g.epoch,g.inputs,g.values),(0,{"a":2},{"a":2,"b":5}))
        self.assertEqual(g.update({"a":5})[1]["b"],2)

    def test_invalid_graph(self):
        for nodes in [[("b",["b"],lambda x:x)],
                      [("b",["c"],lambda x:x),("c",["b"],lambda x:x)],
                      [("a",[],lambda:1)]]:
            with self.assertRaises(ValueError):
                Graph({"a":1},nodes)

    def test_unknown_input(self):
        g = Graph({"a":1},[])
        with self.assertRaises(ValueError):
            g.update({"b":2})
        self.assertEqual(g.epoch,0)

    def test_snapshot_copy(self):
        g = Graph({"a":1},[])
        _, v = g.update({"a":2})
        v["a"]=99
        self.assertEqual(g.values["a"],2)

if __name__ == "__main__":
    unittest.main()
