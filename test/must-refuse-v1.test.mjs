import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { compare, diagnostic } from "../bin/must-refuse-judge.mjs";

const root = join(import.meta.dirname, "..");
const dir = join(root, "fixtures/must-refuse-v1");
const json = path => JSON.parse(readFileSync(path, "utf8"));
const manifest = json(join(dir, "manifest.json"));
const BACKENDS = ["cranelift", "forge", "graal", "java", "js", "llvm", "llvm-nominal", "net", "rs"];

test("every program is listed once, differs from its control and names a rule", () => {
  assert.deepEqual(manifest.groups.map(g => g.id).sort(),
    readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== "expected").map(e => e.name).sort());
  for (const group of manifest.groups) {
    assert.ok(manifest.rules[group.rule].says && manifest.rules[group.rule].source, group.id);
    assert.ok(["check", "durable"].includes(group.mode), group.id);
    const files = readdirSync(join(dir, group.id)).sort();
    assert.deepEqual(files, ["control.atto", ...group.refuse.map(r => r.source)].sort());
    const texts = files.map(f => readFileSync(join(dir, group.id, f), "utf8"));
    assert.equal(new Set(texts).size, files.length, group.id);
  }
});

test("every compiler has an exact expectation for every program", () => {
  assert.deepEqual(readdirSync(join(dir, "expected")).sort(), BACKENDS.map(b => b + ".json").sort());
  for (const backend of BACKENDS) {
    const expected = json(join(dir, "expected", backend + ".json"));
    assert.deepEqual(Object.keys(expected).sort(), manifest.groups.map(g => g.id).sort(), backend);
    for (const group of manifest.groups) {
      const want = expected[group.id];
      if ("unsupported" in want) {
        assert.ok(Object.keys(want).length === 1 && want.unsupported.length >= 5, `${backend} ${group.id}`);
        continue;
      }
      assert.deepEqual(Object.keys(want).sort(), group.refuse.map(r => r.source).sort(), `${backend} ${group.id}`);
      for (const w of Object.values(want))
        assert.ok(typeof w === "string" ? w.length >= 5 : Object.keys(w).length === 1 && (w.other?.length >= 5 || w.accepted?.length >= 10), `${backend} ${group.id}`);
    }
  }
});

const tiny = { groups: [{ id: "g", rule: "S1", refuse: [{ source: "bad.atto" }] }] };
const result = (want, got) => compare(tiny, { g: want }, { g: got }).rows[0].result;
test("only the recorded outcome passes", () => {
  const refused = { "bad.atto": "1:2: E_SEALED: no" }, accepted = { "bad.atto": "ACCEPTED" };
  const gap = { "bad.atto": { accepted: "tracked in an issue" } };
  assert.equal(result({ "bad.atto": "E_SEALED" }, refused), "REFUSED");
  assert.equal(result({ "bad.atto": "E_OTHER" }, refused), "FAIL");
  assert.equal(result({ "bad.atto": "E_SEALED" }, accepted), "FAIL", "a new gap fails");
  assert.equal(result(gap, accepted), "KNOWN_GAP");
  assert.equal(result(gap, refused), "FAIL", "a closed gap must be recorded");
  assert.equal(result({}, refused), "FAIL");
  assert.equal(result({ "bad.atto": { other: "E_SEALED" } }, refused), "OTHER_REASON");
  assert.equal(result({ "bad.atto": { other: "E_PARSE" } }, refused), "FAIL");
  assert.equal(result({ "bad.atto": { other: "E_SEALED" } }, accepted), "FAIL");
  assert.equal(result({ "bad.atto": "" }, refused), "FAIL", "an empty expectation matches nothing");
  assert.equal(result({ "bad.atto": "ACCEPTED" }, accepted), "FAIL");
  assert.equal(result({ unsupported: "no actors" }, { unsupported: "error: no actors" }), "UNSUPPORTED");
  assert.equal(result({ "bad.atto": "E_SEALED" }, { unsupported: "E_SEALED" }), "FAIL", "a refused control earns no credit");
  assert.equal(result({ unsupported: "E_SEALED" }, refused), "FAIL", "new support must be recorded");
});

test("diagnostics drop paths and runtime warnings", () => {
  assert.equal(diagnostic("WARNING: agent\n/tmp/x.atto:3:1: error: E_SEALED: no\n", "/tmp/x.atto"), ":3:1: error: E_SEALED: no");
  assert.equal(diagnostic("", "/tmp/x.atto"), "no message");
});

test("a crash, a missing compiler or an accept-everything compiler never passes", t => {
  const work = mkdtempSync(join(tmpdir(), "must-refuse-test-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const run = compiler => spawnSync(process.execPath, [join(root, "bin/must-refuse-v1.mjs"), "rs", compiler], { encoding: "utf8" });
  const fake = (name, body) => { const p = join(work, name); writeFileSync(p, "#!/bin/sh\n" + body + "\n"); chmodSync(p, 0o755); return p; };
  for (const compiler of [join(work, "missing"), fake("crash", "kill -SEGV $$"), fake("panic", "exit 101"),
    fake("yes", "exit 0"), fake("no", "echo E_SEALED >&2; exit 1")]) {
    assert.ok(compiler.endsWith("missing") || existsSync(compiler));
    assert.equal(run(compiler).status, 1, compiler);
  }
  assert.equal(spawnSync(process.execPath, [join(root, "bin/must-refuse-v1.mjs"), "nope", "x"]).status, 2);
});
