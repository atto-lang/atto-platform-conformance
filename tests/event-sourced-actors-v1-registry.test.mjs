import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const path = new URL('../contracts/event-sourced-actors-v1.json', import.meta.url);
const registry = JSON.parse(fs.readFileSync(path, 'utf8'));

test('event-sourced actor registry is versioned and explicitly proposed', () => {
  assert.equal(registry.contract, 'atto-event-sourced-actors');
  assert.equal(registry.version, 1);
  assert.equal(registry.status, 'PROPOSED_NOT_RATIFIED');
  assert.equal(registry.host_reference_status, 'NOT_EXECUTED');
  assert.equal(registry.compiled_guest_status, 'NOT_EXECUTED');
});

test('registry distinguishes snapshots, state changefeeds and domain events', () => {
  assert.match(registry.distinction.snapshot_persistence, /not an event journal/i);
  assert.match(registry.distinction.state_changefeed, /not necessarily a domain-event history/i);
  assert.match(registry.distinction.event_sourcing, /ordered domain events/i);
  assert.equal(registry.evidence_policy.snapshot_changefeed_is_not_event_sourcing, true);
  assert.equal(registry.evidence_policy.event_sourcing_requires_append_only_domain_events, true);
});

test('all required ES01-ES24 cases are unique and ordered', () => {
  assert.equal(registry.cases.length, 24);
  assert.deepEqual(registry.cases.map(c => c.id), Array.from({length:24}, (_, i) => `ES${String(i+1).padStart(2,'0')}`));
  assert.equal(new Set(registry.cases.map(c => c.id)).size, registry.cases.length);
  for (const c of registry.cases) {
    assert.ok(c.name && c.expected);
    assert.ok(c.positive_control && c.negative_control);
  }
});

test('every backend starts NOT_EXECUTED and no absent execution is promoted', () => {
  const allowed = new Set(registry.evidence_policy.allowed_statuses);
  for (const backend of registry.backend_profiles) {
    for (const c of registry.cases) {
      assert.equal(c.backend_results[backend], 'NOT_EXECUTED', `${backend}/${c.id}`);
      assert.ok(allowed.has(c.backend_results[backend]));
    }
  }
  assert.equal(registry.evidence_policy.zero_step_ci, 'NOT_EXECUTED');
  assert.equal(registry.evidence_policy.host_model_is_guest_evidence, false);
  assert.equal(registry.evidence_policy.source_integrity_is_guest_evidence, false);
  assert.equal(registry.evidence_policy.require_positive_and_negative_controls, true);
});
