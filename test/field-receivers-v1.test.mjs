import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

const dir = join(import.meta.dirname, "..", "fixtures", "field-receivers-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const read = name => readFileSync(join(dir, name), "utf8");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("each refused write differs from an accepted program by one word", () => {
  const good = read("write-type-first.atto");
  assert.equal(read("reject-write-read-receiver.atto"), good.replace("(mut self: Counter)", "(self: Counter)"));
  assert.equal(read("reject-write-read-receiver-type-first.atto"), good.replace("(mut self: Counter)", "(Counter self)"));
  assert.equal(read("reject-const-object.atto"), good.replace("val mut c", "const c"));
  assert.equal(read("write-plain-val.atto"), good.replace("val mut c", "val c"));
  assert.equal(read("write-name-first.atto"), good.replace("int by, bool twice", "by: int, twice: bool"));
});

test("a refusal needs its own error, not any failure", () => {
  for (const c of manifest.cases.filter(c => c.expect === "fail")) {
    for (const text of c.text) {
      assert.ok(judge(c, { status: 1, stderr: text }), c.source);
      assert.ok(!join(dir, c.source).includes(text), "a file name in an error must not count");
    }
    assert.equal(judge(c, { status: 1, stderr: `${c.source}: 4:22: E_SYNTAX: expected an identifier` }), false);
    assert.equal(judge(c, { status: 42 }), false);
  }
});
