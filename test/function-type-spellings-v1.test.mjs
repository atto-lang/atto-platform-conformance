import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

const dir = join(import.meta.dirname, "..", "fixtures", "function-type-spellings-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const source = c => readFileSync(join(dir, c.source), "utf8");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("the spelling cases differ only in the type", () => {
  const cases = manifest.cases.filter(c => c.plan_ids.includes("F01"));
  assert.equal(cases.length, 11);
  const types = cases.map(c => source(c).match(/fnc apply\((.*) f\): int/)[1]);
  assert.equal(new Set(types).size, cases.length);
  assert.equal(new Set(cases.map((c, i) => source(c).replace(types[i], "TYPE"))).size, 1);
});

test("an exit case needs the exact code, and a late rejection fails", () => {
  const exit = manifest.cases.find(c => c.expect === "exit");
  assert.ok(judge(exit, { status: 42 }));
  for (const status of [0, 1, 41]) assert.equal(judge(exit, { status }), false);
  for (const c of manifest.cases.filter(c => c.expect === "fail")) {
    assert.ok(c.before_guest_code && source(c).includes('print("ran")'), c.source);
    assert.ok(judge(c, { status: 1, stderr: "argument 1" }));
    assert.equal(judge(c, { status: 1, stdout: "ran", stderr: "argument 1" }), false);
  }
});
