import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import suite from '../conformance/single-line-named-calls-v1.json' with { type: 'json' };

const cases = new Map(suite.cases.map(c => [c.id, c]));
test('single-line named call targets have controls or required rejection categories', () => {
  assert.equal(suite.status, 'TARGET_NOT_EXECUTED');
  assert.equal(cases.size, suite.cases.length);
  for (const id of ['scalar', 'equals-reverse', 'equals-pun', 'reverse', 'mixed-reverse', 'expression', 'pair']) {
    assert.equal(cases.get('line-' + id).expected.decimal, '42');
  }
  for (const id of ['prefix-value', 'missing', 'duplicate', 'unknown', 'unbound',
    'equals-duplicate', 'equals-missing', 'equality-label',
    'positional', 'joined', 'empty', 'mixed-separators', 'comma-newline']) {
    assert.equal(cases.get('line-' + id).expected.artifact, false);
  }
  for (const { source, control, expected } of cases.values()) {
    assert.match(source, /pub fnc main\(\): int/);
    if (control) {
      assert.equal(expected.kind, 'return-i64');
      assert.match(control, /return (connect|f)\(.*\);\n}$/);
      assert.equal(source.slice(0, source.lastIndexOf('return ')),
        control.slice(0, control.lastIndexOf('return ')));
    } else {
      assert.equal(expected.kind, 'semantic-or-syntax-rejection');
      assert.equal(expected.artifact, false);
      assert.ok(expected.category);
    }
  }
});

test('explicit labels, mixed arguments and two puns preserve connect bindings', () => {
  for (const [id, first, second] of [
    ['explicit', 'host: "api.com"', 'port: 443'],
    ['mixed', ':host', 'port: 443'],
    ['equals', 'host="api.com"', 'port=443'],
    ['colon-equals', 'host: "api.com"', 'port=443'],
    ['pun-equals', ':host', 'port=443'],
    ['puns', ':host', ':port'],
  ]) {
    const c = cases.get('line-' + id);
    assert.ok(c.source.endsWith(`return connect ${first} ${second}\n}`));
    assert.ok(c.control.endsWith(`return connect(${first}, ${second});\n}`));
    assert.equal(c.expected.decimal, '443');
  }
});

if (process.env.ATTO_SPEC_DIR) {
  test('guest sources and controls match the spec fragments', () => {
    const path = resolve(process.env.ATTO_SPEC_DIR, 'conformance/unparenthesized-invocation-v1.json');
    const fragments = JSON.parse(readFileSync(path, 'utf8')).cases.filter(c => c.id.startsWith('line-'));
    assert.deepEqual(new Set(fragments.map(c => c.id)), new Set(cases.keys()));
    for (const fragment of fragments) {
      const c = cases.get(fragment.id);
      assert.ok(c.source.endsWith(`return ${fragment.source}\n}`), c.id);
      assert.equal(fragment.expected, c.control ? 'accept' : 'reject', c.id);
      if (c.control) assert.ok(c.control.endsWith(`return ${fragment.equivalent};\n}`), c.id);
    }
  });
}
