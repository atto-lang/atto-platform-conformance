import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const contract = load('../contracts/cooperative-deadlock-v1.json');
const mutex = load('../contracts/mutex-async-lease-v1.json');

test('cooperative deadlock cases link to executable guest fixtures and the contention probe', () => {
  assert.equal(contract.schema, 'atto.conformance.cooperative-deadlock.v1');
  assert.equal(contract.status, 'TARGET_GUEST_NOT_EXECUTED');
  for (const id of contract.compile_cases['mutex-async-lease-v1.json']) {
    const entry = mutex.cases.find(entry => entry.id === id);
    assert.equal(entry?.kind, 'compile_negative', id);
    assert.equal(entry.guest_artifact, false);
    const source = readFileSync(new URL(`../${mutex.fixtures_dir}/${entry.source}`, import.meta.url),
      'utf8');
    assert.ok(source.includes(entry.expected_diagnostic), id);
  }
  const serial = contract.compile_cases['typed-actor-reply'];
  assert.equal(serial.kind, 'compile_negative_probe');
  assert.equal(serial.guest_artifact, false);
  assert.deepEqual(contract.runtime_probes.find(probe => probe.id === 'nonparking-lock-contention')
    .required_order, mutex.cases.find(entry => entry.id === 'contention-nonparking').required_order);
  assert.deepEqual(contract.backend_guest_evidence, {
    'atto-source.llvm': 'NOT_EXECUTED',
    'atto-source.cranelift': 'NOT_EXECUTED',
    'atto-source.net': 'NOT_EXECUTED',
  });
});

// Reference transitions for the mandatory single-producer slice. This
// consumes already-authenticated logical IDs and abstracts runtime arbitration.
function replay({ id, steps, capacity = 8 }) {
  const waits = new Map();
  const epochs = new Map();

  function witness(waiter, producer) {
    const path = [waiter];
    for (let current = producer; current !== undefined; current = waits.get(current)?.producer) {
      path.push(current);
      if (current === waiter) return path;
      assert.ok(path.length <= waits.size + 2, 'a prior edge formed a cycle');
    }
    return undefined;
  }

  function transition(step) {
    const { op, waiter, epoch, producer } = step;
    const current = waits.get(waiter);
    switch (op) {
      case 'yield':
        assert.ok(!current, 'a parked logical execution cannot cooperate');
        return { status: 'runnable' };
      case 'settle':
        if (current?.epoch !== epoch) return { status: 'stale' };
        waits.delete(waiter);
        return { status: step.outcome };
      case 'wait':
        if (current || epoch <= (epochs.get(waiter) ?? 0)) return { status: 'stale' };
        epochs.set(waiter, epoch);
        if (step.ready) return { status: 'ready' };
        if (waits.size === capacity) return { status: 'capacity' };
        break;
      case 'retarget':
        if (current?.epoch !== epoch) return { status: 'stale' };
        waits.delete(waiter);
        break;
      default:
        assert.fail(`unknown operation: ${op}`);
    }
    const mandatoryProducer = step.alternative ? undefined : producer;
    const cycle = witness(waiter, mandatoryProducer);
    if (cycle) return { status: 'deadlock', witness: cycle };
    waits.set(waiter, { epoch, producer: mandatoryProducer });
    return { status: 'pending' };
  }

  for (const step of steps) {
    const result = transition(step);
    assert.equal(result.status, step.expect, `${id} ${step.op} ${step.waiter}`);
    assert.deepEqual(result.witness, step.witness);
    assert.ok(waits.size <= capacity);
  }
  assert.equal(waits.size, 0, 'pending wait leaked at the end of the scenario');
}

for (const scenario of contract.model_scenarios)
  test(`cooperative deadlock reference: ${scenario.id}`, () => replay(scenario));
