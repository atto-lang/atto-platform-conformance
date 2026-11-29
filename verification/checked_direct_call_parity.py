"""Scoped direct-call parity: checked local calls, not complete dependencies.
Run without arguments for the finite projection model, or with compiler paths
to exercise actual public .NET and Cranelift producers.
"""
import argparse
import hashlib
import itertools
import json
import pathlib
import subprocess
import tempfile


def need(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    result = {}
    for k, v in pairs:
        need(k not in result, "duplicate JSON member")
        result[k] = v
    return result


def nonfinite(value):
    raise ValueError(value)


def decode(raw):
    return json.loads(raw.decode("utf-8", errors="strict"),
                      object_pairs_hook=unique, parse_constant=nonfinite)


def identity(doc, source, unit, producer, schema):
    need(type(doc) is dict and doc.get("schema") == schema, "schema")
    need(doc.get("producer") == producer, "producer")
    need(doc.get("unit") == unit, "unit")
    need(doc.get("source_sha256") == hashlib.sha256(source).hexdigest(), "digest")


def key(name, arity):
    import re
    need(type(name) is str and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,127}", name) is not None, "name")
    need(type(arity) is int and 0 <= arity <= 1024, "arity")
    return f"{name}/{arity}"


def canonical(declarations, edges):
    need(type(declarations) is list and len(declarations) > 0, "declarations")
    need(all(type(d) is str and d.count("/") == 1 and
             d.split("/")[1].isascii() and d.split("/")[1].isdigit() and
             len(d.split("/")[1]) <= 4 and
             key(d.split("/")[0], int(d.split("/")[1])) == d for d in declarations), "declaration key")
    names = set(declarations)
    need(len(names) == len(declarations) and "main/0" in names, "duplicate/missing declaration")
    need(type(edges) is list, "edge list")
    result = set()
    for edge in edges:
        need(type(edge) is list and len(edge) == 2 and all(type(x) is str and x in names for x in edge), "edge identity")
        need(tuple(edge) not in result, "duplicate edge")
        result.add(tuple(edge))
    return tuple(sorted(names)), tuple(sorted(result))


def cranelift(doc, source, unit):
    identity(doc, source, unit, "atto-source.cranelift", "atto-index-checked-direct-calls-v1")
    need(doc.get("dependency_complete") is False, "scope must remain incomplete")
    return canonical(doc["declarations"], doc["direct_calls"])


def net(doc, source, unit):
    identity(doc, source, unit, "atto-source.net", "atto-index-scalar-cfg-v1")
    need(doc.get("scope") == "normal-flow-scalar-ssa", "scope")
    functions = doc["functions"]
    names = {}
    for f in functions:
        need(type(f["params"]) is list and f["name"] not in names, "function identity")
        names[f["name"]] = key(f["name"], len(f["params"]))
    edges = set()
    for f in functions:
        for b in f["blocks"]:
            for op in b["ops"]:
                if op["op"] == "Call":
                    target = op["target"]
                    need(target in names and type(op["args"]) is list and
                         len(op["args"]) == int(names[target].split("/")[1]), "call target/arity")
                    edges.add((names[f["name"]], names[target]))
    return canonical(list(names.values()), [list(e) for e in sorted(edges)])


def model():
    nodes = ["main/0", "a/1", "b/1"]
    pairs = list(itertools.product(nodes, repeat=2))
    cases = mutations = 0
    for mask in range(1 << len(pairs)):
        edges = [list(e) for i, e in enumerate(pairs) if mask & (1 << i)]
        expected = (tuple(sorted(nodes)), tuple(sorted(tuple(e) for e in edges)))
        need(canonical(nodes, edges) == expected, "projection mismatch")
        need(canonical(nodes[::-1], edges[::-1]) == expected, "order dependence")
        cases += 1
        if edges:
            need(canonical(nodes, edges[1:]) != expected, "omission not detected")
            try:
                canonical(nodes, edges + [edges[0]])
            except ValueError:
                pass
            else:
                raise AssertionError("duplicate admitted")
            mutations += 2
    print(f"CALL_GRAPH_MODEL graphs={cases} mutation_controls={mutations}", flush=True)


def run(argv):
    p = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    need(p.returncode == 0 and len(p.stdout) <= 16 * 1024 * 1024,
         f"compiler failure: {p.returncode}: {p.stderr[:2000]!r}")
    return p.stdout


def actual(net_dll, cranelift_exe):
    fixtures = [
        ("chain", "fnc increment(int x): int { return x + 1; } fnc twice(int x): int { return x + x; } fnc main(): int { return twice(increment(10)); }",
         ["increment/1", "twice/1", "main/0"], [["main/0", "increment/1"], ["main/0", "twice/1"]]),
        ("order", "fnc choose(int a, int b): int { return a - b; } fnc main(): int { return choose(42, 21); }",
         ["choose/2", "main/0"], [["main/0", "choose/2"]]),
        ("dormant", "fnc twice(int x): int { return x + x; } fnc dormant(int x): int { return twice(x); } fnc main(): int { return twice(3) + twice(4); }",
         ["dormant/1", "twice/1", "main/0"], [["dormant/1", "twice/1"], ["main/0", "twice/1"]]),
        ("isolated", "fnc main(): int { return 42; }", ["main/0"], []),
    ]
    with tempfile.TemporaryDirectory() as tmp:
        for name, source, declarations, edges in fixtures:
            data = source.encode("utf-8")
            path = pathlib.Path(tmp) / (name + ".atto")
            path.write_bytes(data)
            unit = "logical/日本😀/" + name
            a = run(["dotnet", net_dll, "--index-cfg-v1", str(path), unit])
            b = run([cranelift_exe, "--index-call-graph-v1", str(path), unit])
            expected = canonical(declarations, edges)
            need(net(decode(a), data, unit) == expected, "NET mismatch " + name)
            need(cranelift(decode(b), data, unit) == expected, "Cranelift mismatch " + name)
            need(path.read_bytes() == data, "source changed")
            print("CALL_GRAPH_PASS", name, hashlib.sha256(a).hexdigest(), hashlib.sha256(b).hexdigest(), flush=True)
        # Explicitly observe the non-common forward-reference profile. It is
        # not part of the positive parity inventory or a normative rejection rule.
        forward = "fnc dormant(int x): int { return twice(x); } fnc twice(int x): int { return x + x; } fnc main(): int { return twice(3) + twice(4); }"
        data = forward.encode("utf-8")
        path = pathlib.Path(tmp) / "forward.atto"
        path.write_bytes(data)
        unit = "logical/forward"
        expected = canonical(["dormant/1", "main/0", "twice/1"], [["dormant/1", "twice/1"], ["main/0", "twice/1"]])
        b = run([cranelift_exe, "--index-call-graph-v1", str(path), unit])
        need(cranelift(decode(b), data, unit) == expected, "Cranelift forward reference")
        a = subprocess.run(["dotnet", net_dll, "--index-cfg-v1", str(path), unit],
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        if a.returncode == 0:
            need(net(decode(a.stdout), data, unit) == expected, "NET forward reference mismatch")
            print("FORWARD_REFERENCE_PROFILE net=accepted cranelift=accepted", flush=True)
        else:
            need(not a.stdout and b"forward typed helper call" in a.stderr, "unexpected NET failure")
            print("FORWARD_REFERENCE_PROFILE net=unsupported cranelift=accepted", flush=True)
    print(f"CALL_GRAPH_LEDGER fixtures={len(fixtures)} producer_projections={2*len(fixtures)} pairs={len(fixtures)} dependency_complete=false", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--net")
    p.add_argument("--cranelift")
    args = p.parse_args()
    model()
    if args.net or args.cranelift:
        need(args.net and args.cranelift, "both compilers required")
        actual(str(pathlib.Path(args.net).resolve()), str(pathlib.Path(args.cranelift).resolve()))
