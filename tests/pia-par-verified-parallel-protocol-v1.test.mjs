// HOST-ONLY registry integrity and reference-model checks.
// This test does not parse .atto source, generate or discharge an obligation,
// run a solver, check a certificate, compile, lower, emit a kernel, dispatch a
// device or execute any AttoLang guest. It cannot promote any backend.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const registry = JSON.parse(
  readFileSync(new URL('contracts/pia-par-verified-parallel-protocol-v1.json', root), 'utf8'),
);
const manifest = JSON.parse(
  readFileSync(new URL('fixtures/pia-par-verified-parallel-protocol-v1/manifest.json', root), 'utf8'),
);
const fixtureRoot = new URL('fixtures/pia-par-verified-parallel-protocol-v1/', root);

const backends = ['rust-wasm', 'java-graalvm', 'llvm', 'net-nativeaot', 'forge', 'cranelift', 'js'];
const obligationIds = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'O7', 'O8', 'O9'];
const EXECUTED = 'NOT_EXECUTED';

const shaBlob = source => createHash('sha1')
  .update(`blob ${Buffer.byteLength(source, 'utf8')}\0`)
  .update(source)
  .digest('hex');

// Reference model 1: pairwise-disjoint write sets.
function disjoint(sets) {
  for (let a = 0; a < sets.length; a += 1) {
    for (let b = a + 1; b < sets.length; b += 1) {
      if (sets[a].some(cell => sets[b].includes(cell))) return false;
    }
  }
  return true;
}

// Reference model 2: directed topology has no cycle reachable from any node.
function isAcyclic(edges) {
  const nodes = new Set();
  for (const [from, to] of edges) { nodes.add(from); nodes.add(to); }
  const state = new Map(); // 0 unvisited, 1 on stack, 2 done
  const visit = node => {
    if (state.get(node) === 1) return false;
    if (state.get(node) === 2) return true;
    state.set(node, 1);
    for (const [from, to] of edges) {
      if (from === node && !visit(to)) return false;
    }
    state.set(node, 2);
    return true;
  };
  for (const node of nodes) if (!visit(node)) return false;
  return true;
}

// Reference model 3: affine device lease settles at most once.
function simulateLease(ops) {
  const legal = {
    Idle: {submit: 'Submitted'},
    Submitted: {fence: 'Completed', cancel: 'Cancelled'},
    Completed: {fence: 'Completed'},
    Cancelled: {fence: 'Cancelled'},
  };
  let state = 'Idle';
  let settled = 0;
  for (const op of ops) {
    if (op === 'publish') return {ok: state === 'Completed', settled};
    const next = legal[state]?.[op];
    if (!next) return {ok: false, settled};
    if (next !== state && (next === 'Completed' || next === 'Cancelled')) settled += 1;
    state = next;
  }
  return {ok: true, settled};
}

const tierIndex = tier => registry.dischargeTiers.indexOf(tier);
const fixturesById = new Map(manifest.fixtures.map(fixture => [fixture.id, fixture]));
const casesById = new Map(registry.cases.map(entry => [entry.id, entry]));

test('registry and manifest identity', () => {
  assert.equal(registry.schema, 'atto.pia-par-verified-parallel-protocol.v1/1');
  assert.equal(registry.status, 'TARGET_SOURCE_ONLY');
  assert.equal(manifest.id, 'atto-pia-par-verified-parallel-protocol-v1');
  assert.equal(manifest.status, 'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.equal(manifest.spec, registry.spec);
  assert.equal(manifest.specPr, registry.specPr);
  assert.equal(registry.companionManifest, 'fixtures/pia-par-verified-parallel-protocol-v1/manifest.json');
  assert.equal(registry.spec, 'atto-lang/atto-spec/research/pia-par-verified-parallel-protocol-v1.md');
  assert.match(registry.specPr, /^https:\/\/github\.com\/atto-lang\/atto-spec\/pull\/\d+$/);
});

test('evidence is explicitly not executed', () => {
  assert.equal(registry.evidence.kind, 'HOST_ONLY');
  for (const field of ['guest_execution', 'verifier_execution', 'gpu_execution']) {
    assert.equal(registry.evidence[field], EXECUTED, `${field} must not claim execution`);
  }
  assert.deepEqual(registry.backends, backends);
  assert.deepEqual(Object.keys(registry.backendRoles), backends);
  for (const role of Object.values(registry.backendRoles)) {
    assert.match(role, /no .*claimed|no proof|no obligation/i);
  }
});

test('discharge tiers are ordered, unique and cover every default', () => {
  assert.deepEqual(registry.dischargeTiers, [
    'typed-effect-fact', 'intervals', 'presburger', 'smt', 'trusted-or-reject',
  ]);
  assert.equal(new Set(registry.dischargeTiers).size, registry.dischargeTiers.length);
  for (const obligation of registry.obligations) {
    assert.ok(tierIndex(obligation.defaultTier) >= 0, `${obligation.id} defaultTier must be declared`);
  }
  assert.match(registry.tierRules.skippedIsNotProved, /rejects a skipped goal/);
  assert.match(registry.tierRules.unknown, /never proved/);
});

test('obligations O1-O9 are complete and ordered', () => {
  assert.deepEqual(registry.obligations.map(o => o.id), obligationIds);
  for (const obligation of registry.obligations) {
    assert.ok(obligation.name && obligation.generatedWhen && obligation.failureMode && obligation.requiredEvidence);
    assert.match(obligation.failureMode, /reject|fail|admission/i);
  }
});

test('protocol model is finite, typed and terminal-aware', () => {
  const model = registry.protocolModel;
  assert.ok(model.states.includes('Idle'));
  for (const terminal of model.terminal) assert.ok(model.states.includes(terminal));
  for (const transition of model.transitions) {
    assert.ok(model.states.includes(transition.from), `${transition.from} must be a state`);
    assert.ok(model.states.includes(transition.to), `${transition.to} must be a state`);
    assert.ok(!model.terminal.includes(transition.from), `terminal ${transition.from} must not emit`);
  }
  assert.match(model.linearity.lease, /affine/);
  assert.match(model.topology.fanIn, /tree join/);
  assert.match(model.completion.exactlyOnce, /not exactly-once distributed delivery/);
  assert.match(model.completion.cancellation, /not quiescence/);
  assert.match(model.safeMessaging.tenant, /one tenant/);
});

test('erasure and certificate rules are fail-closed', () => {
  assert.match(registry.erasure.otherwise, /restore the check/);
  assert.match(registry.certificates.rejectWhen, /does not match/);
  assert.match(registry.certificates.runtime, /cannot mint a receipt/);
  assert.match(registry.gpu.aot, /NVRTC/);
  assert.match(registry.gpu.placement, /no silent CPU fallback/);
});

test('cases are unique, paired and marked NOT_EXECUTED on every backend', () => {
  assert.equal(casesById.size, registry.cases.length);
  for (const entry of registry.cases) {
    assert.match(entry.id, /^PPV1-\d{3}$/);
    assert.ok(['positive', 'negative'].includes(entry.classification));
    assert.deepEqual(Object.keys(entry.execution).sort(), [...backends].sort());
    for (const backend of backends) {
      assert.equal(entry.execution[backend], EXECUTED, `${entry.id}/${backend} must not claim execution`);
    }
    if (entry.classification === 'positive') {
      assert.ok(['admitted', 'settled'].includes(entry.expected.kind));
      assert.equal(entry.expected.guest_artifact, true);
    } else {
      assert.equal(entry.expected.kind, 'rejected');
      assert.match(entry.expected.code, /^E_/);
      assert.equal(entry.expected.guest_artifact, false);
    }
  }
  assert.ok(registry.cases.some(entry => entry.classification === 'positive'));
  assert.ok(registry.cases.some(entry => entry.classification === 'negative'));
});

test('every case names a pinned source fixture with matching kind and markers', () => {
  const referenced = new Set();
  for (const entry of registry.cases) {
    assert.ok(entry.fixtureId, `${entry.id} must name a fixture`);
    const fixture = fixturesById.get(entry.fixtureId);
    assert.ok(fixture, `${entry.id} references missing fixture ${entry.fixtureId}`);
    referenced.add(fixture.id);
    const expectedKind = entry.classification === 'positive' ? 'accept' : 'reject';
    assert.equal(fixture.kind, expectedKind, `${entry.id} kind mismatch`);
    assert.equal(fixture.status, 'not_executed');

    const source = readFileSync(new URL(fixture.path, fixtureRoot), 'utf8');
    assert.equal(shaBlob(source), fixture.blob, `${fixture.path} blob must match`);
    for (const marker of fixture.markers) {
      assert.ok(source.includes(marker), `${fixture.path} must contain marker ${JSON.stringify(marker)}`);
    }
  }
  for (const fixture of manifest.fixtures) {
    assert.ok(referenced.has(fixture.id), `fixture ${fixture.id} is not referenced by a case`);
  }
  assert.equal(new Set(manifest.fixtures.map(f => f.id)).size, manifest.fixtures.length);
  assert.equal(new Set(manifest.fixtures.map(f => f.blob)).size, manifest.fixtures.length);
});

test('manifest backend results stay not_executed', () => {
  assert.deepEqual(Object.keys(manifest.backendResults).sort(), [...backends].sort());
  for (const backend of backends) assert.equal(manifest.backendResults[backend], 'not_executed');
});

test('reference model: disjointness agrees with admission', () => {
  for (const entry of registry.cases) {
    const sets = entry.model?.writeSets;
    if (!sets) continue;
    assert.equal(
      disjoint(sets),
      entry.classification === 'positive',
      `${entry.id} disjointness must agree with its classification`,
    );
  }
  // Mutation control: swapping one tile must be detected.
  assert.equal(disjoint([[0, 2, 4], [1, 3, 5]]), true);
  assert.equal(disjoint([[0, 2, 4], [2, 5, 7]]), false);
});

test('reference model: topology acyclicity agrees with the cycle gate', () => {
  for (const entry of registry.cases) {
    const model = entry.model;
    if (!model?.topology) continue;
    const acyclic = model.edges ? isAcyclic(model.edges) : model.topology === 'tree';
    assert.equal(acyclic, model.topology === 'tree', `${entry.id} topology must agree with edges`);
    if (entry.expected.deadlock === true) assert.equal(acyclic, false);
    if (entry.expected.deadlock === false) assert.equal(acyclic, true);
  }
  assert.equal(isAcyclic([['root', 'left'], ['root', 'right']]), true);
  assert.equal(isAcyclic([['Waiting', 'AwaitingPong'], ['AwaitingPong', 'Waiting']]), false);
});

test('reference model: affine lease settles at most once', () => {
  for (const entry of registry.cases) {
    const model = entry.model;
    if (!model?.leaseOps) continue;
    const result = simulateLease(model.leaseOps);
    assert.equal(result.settled, model.settled, `${entry.id} settlement count`);
    if (entry.classification === 'positive') assert.equal(result.ok, true, `${entry.id} must be a legal trace`);
    if (entry.classification === 'negative') assert.equal(result.ok, false, `${entry.id} must be an illegal trace`);
    assert.ok(result.settled <= 1, `${entry.id} must never settle twice`);
  }
  assert.deepEqual(simulateLease(['submit', 'fence']), {ok: true, settled: 1});
  assert.deepEqual(simulateLease(['submit', 'cancel', 'fence']), {ok: true, settled: 1});
  assert.deepEqual(simulateLease(['submit', 'copy', 'fence']), {ok: false, settled: 0});
  assert.deepEqual(simulateLease(['submit', 'publish', 'fence']), {ok: false, settled: 0});
});

test('reference model: declared tiers are orderable and unknown is not a tier', () => {
  for (const entry of registry.cases) {
    for (const [obligation, tier] of Object.entries(entry.expected.tiers ?? {})) {
      assert.ok(obligationIds.includes(obligation), `${entry.id} names unknown obligation ${obligation}`);
      if (tier === 'unknown') {
        assert.equal(entry.classification, 'negative');
        assert.equal(tierIndex('unknown'), -1);
      } else {
        assert.ok(tierIndex(tier) >= 0, `${entry.id}/${obligation} tier ${tier} is not declared`);
      }
    }
    for (const obligation of entry.expected.obligations ?? []) {
      assert.ok(obligationIds.includes(obligation), `${entry.id} names unknown obligation ${obligation}`);
    }
  }
  assert.equal(tierIndex('intervals') < tierIndex('presburger'), true);
  assert.equal(tierIndex('presburger') < tierIndex('smt'), true);
});

test('negative cases cannot smuggle runtime codegen or tenant mixing', () => {
  for (const entry of registry.cases) {
    if (entry.model?.runtimeCodegen === true) assert.equal(entry.classification, 'negative');
    if ((entry.model?.tenants ?? []).length > 1) assert.equal(entry.classification, 'negative');
  }
  assert.ok(registry.cases.every(entry => entry.expected.kind !== 'executed' && entry.expected.kind !== 'passed'));
});

test('checked i64 reassociation requires intermediate-range proof, not a law assertion', () => {
  const entry = casesById.get('PPV1-002');
  const fixture = fixturesById.get(entry.fixtureId);
  assert.equal(entry.classification, 'negative');
  assert.equal(fixture.kind, 'reject');
  assert.equal(entry.expected.guest_artifact, false);
  assert.equal(entry.expected.tiers.O4, 'unknown');
  const hi = (1n << 63n) - 1n, lo = -(1n << 63n);
  const checked = (a, b) => {
    const s = a + b;
    if (s < lo || s > hi) throw new RangeError('overflow');
    return s;
  };
  assert.throws(() => checked(checked(hi, 1n), -1n), RangeError);
  assert.equal(checked(hi, checked(1n, -1n)), hi);
  assert.equal(checked(checked(-1n, hi), 1n), hi);
  assert.throws(() => checked(-1n, checked(hi, 1n)), RangeError);
  for (const a of [lo, -1n, 0n, 1n, hi]) {
    assert.equal(checked(a, 0n), a);
    assert.equal(checked(0n, a), a);
  }
});
