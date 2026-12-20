import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "fixtures", "std-async-composition-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

test("std.async fixtures: manifest is consistent", () => {
  assert.equal(manifest.schema, "atto.std-async-composition.v1");
  const seen = new Set();
  for (const c of manifest.cases) {
    assert.ok(existsSync(join(dir, c.source)), `missing ${c.source}`);
    assert.ok(!seen.has(c.source), `duplicate ${c.source}`);
    seen.add(c.source);
    assert.ok(["stdout", "stdout_contains", "fail"].includes(c.expect), c.expect);
    assert.ok(c.text.length > 0 || c.expect === "stdout", `empty oracle for ${c.source}`);
    assert.ok(c.plan_ids.length > 0, `no plan id for ${c.source}`);
  }
  for (const id of ["A02", "A03", "A04", "A05", "A08", "A18"]) {
    assert.ok(manifest.cases.some(c => c.plan_ids.includes(id)), `plan ${id} uncovered`);
  }
});

test("std.async fixtures: callable names are snake_case", () => {
  for (const c of manifest.cases) {
    const src = readFileSync(join(dir, c.source), "utf8");
    for (const [, name] of src.matchAll(/Future\.([A-Za-z_]+)\(/g)) {
      assert.match(name, /^[a-z][a-z0-9_]*$/, `${c.source}: Future.${name}`);
    }
  }
});

test("std.async fixtures: backend claims cite evidence", () => {
  for (const [backend, entry] of Object.entries(manifest.backends)) {
    if (entry.status === "NOT_EXECUTED") continue;
    assert.ok(entry.evidence, `${backend} claims ${entry.status} without evidence`);
    const ev = JSON.parse(readFileSync(join(import.meta.dirname, "..", entry.evidence), "utf8"));
    assert.equal(ev.backend, backend);
    assert.equal(ev.summary.total, manifest.cases.length);
    assert.match(ev.compiler.head, /^[0-9a-f]{40}$/);
    if (entry.status === "REJECTS_UNSUPPORTED") {
      // Fail-closed claim: every case rejected, never an artifact.
      assert.equal(ev.summary.rejected_without_artifact, manifest.cases.length);
      assert.equal(ev.summary.unexpected_accept, 0);
      assert.ok(ev.cases.every(c => c.exit !== 0 && c.artifact_emitted === false));
    } else {
      assert.equal(ev.summary.failed, 0);
    }
  }
});
