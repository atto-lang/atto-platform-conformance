import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

const dir = join(import.meta.dirname, "..", "fixtures", "array-elements-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const read = name => readFileSync(join(dir, name), "utf8");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("a panic program passes only if it starts and then fails", () => {
  for (const c of manifest.cases.filter(c => c.source.startsWith("panic-"))) {
    assert.match(read(c.source), /stdio\.println\("before"\);/);
    assert.match(read(c.source), /return 0;\n}\n$/);
    assert.ok(judge(c, { status: 1, stdout: "before\n" }), c.source);
    assert.equal(judge(c, { status: 0, stdout: "before\n" }), false, "it went on after the bad index");
    assert.equal(judge(c, { status: 1, stderr: `${c.source}: 2:7: E_SYNTAX` }), false, "it did not compile");
  }
});

test("the refused program differs from an accepted one only by mut and borrow!", () => {
  assert.equal(read("reject-write-through-plain-parameter.atto"),
    read("write-through-mut-parameter.atto").replace("(mut Array", "(Array").replace("borrow! ", ""));
});
