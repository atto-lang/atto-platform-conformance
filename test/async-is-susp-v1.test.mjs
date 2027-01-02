import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "fixtures", "async-is-susp-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const source = name => readFileSync(join(dir, name), "utf8");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("each async program is its susp twin with one word changed and the same expectation", () => {
  const twins = manifest.cases.filter(c => c.source.endsWith("-async.atto") && !c.plan_ids.includes("A06"));
  assert.equal(twins.length, 5);
  for (const c of twins) {
    const other = c.source.replace("-async.atto", "-susp.atto");
    assert.equal(source(c.source).replaceAll("async ", "susp "), source(other));
    const { source: _a, ...expected } = c, { source: _b, ...twin } = manifest.cases.find(x => x.source === other);
    assert.deepEqual(expected, twin);
  }
});
