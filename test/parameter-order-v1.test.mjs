import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

const dir = join(import.meta.dirname, "..", "fixtures", "parameter-order-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const read = name => readFileSync(join(dir, name), "utf8");
const typeFirst = text => text.replace(/\b([a-z]\w*): (int|bool)\b/g, "$2 $1");

test("every fixture is listed once and covers a stated requirement", () => {
  assert.deepEqual(manifest.cases.map(c => c.source).sort(),
    readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
  assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
    Object.keys(manifest.requirements).sort());
});

test("the programs of each callable differ only in parameter order", () => {
  const heads = { fnc: "fnc hi", routine: "routine hi", mtd: "mtd (X self) hi" };
  for (const [kind, head] of Object.entries(heads)) {
    const first = read(`${kind}-type-first.atto`);
    const name = read(`${kind}-name-first.atto`);
    const mixed = read(`${kind}-mixed.atto`);
    assert.ok(first.includes(`${head}(int a, bool b) -> void {}`), kind);
    assert.ok(name.includes(`${head}(a: int, b: bool) -> void {}`), kind);
    assert.equal(new Set([first, name, mixed]).size, 3);
    assert.equal(typeFirst(name), first);
    assert.equal(typeFirst(mixed), first);
    const both = read(`reject-both-orders-${kind}.atto`);
    assert.ok(both.includes(`${head}(int a, bool b)`) && both.includes(`${head}(a: int, b: bool)`), kind);
  }
});

test("a duplicate must be rejected before the guest prints", () => {
  for (const c of manifest.cases.filter(c => c.expect === "fail")) {
    assert.ok(c.before_guest_code && read(c.source).includes('print("ran")'), c.source);
    for (const text of c.text) {
      assert.ok(judge(c, { status: 1, stderr: `${text} hi` }));
      assert.equal(judge(c, { status: 1, stdout: "ran", stderr: `${text} hi` }), false);
      assert.ok(!join(dir, c.source).includes(text), "a file name in an error must not count");
    }
    assert.equal(judge(c, { status: 1, stderr: `${c.source}: 4:22: E_SYNTAX: expected an identifier` }), false);
    assert.equal(judge(c, { status: 0 }), false);
  }
});
