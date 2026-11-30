import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('../fixtures/design-pattern-guests-v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
test('design-pattern inputs pin the exact historically executed browser source blobs', () => {
  assert.equal(manifest.schemaVersion,1);
  assert.deepEqual(manifest.cases.map(c=>c.id),["command","interpreter","function-composition","fold","data-pipeline","regulator","event-sourcing","retry","singleton","adapter","decorator","facade","proxy","chain-of-responsibility","mediator","state","template-method","unfold","memoization","logging-aspect","transaction-aspect","authorization-aspect","spectator","patch","extension","heterarchical-design","caching-aspect","repository","unit-of-work","cqrs","saga","publish-subscribe","producer-consumer","supervision","backpressure","circuit-breaker"]);
  assert.equal(new Set(manifest.cases.map(c=>c.blob)).size,36);
  assert.deepEqual(readdirSync(root).sort(),['manifest.json',...manifest.cases.map(c=>c.path)].sort());
  assert.match(manifest.source.commit,/^[0-9a-f]{40}$/);
  assert.equal(manifest.source.tree,'d2e72f719bc4fc0916059e41a09ec0153ca7f6a5');
  assert.match(manifest.source.compilerSha256,/^[0-9a-f]{64}$/);
  for (const c of manifest.cases) {
    assert.match(c.id,/^[a-z0-9-]+$/);
    assert.equal(c.path,c.id+'.atto');
    assert.equal(blob(readFileSync(new URL(c.path,root))),c.blob,c.id);
    assert.deepEqual(c.expected,{kind:'value',value:'42',stdout:c.id==='logging-aspect'?'begin\nend\n':''});
    assert.equal(c.status,'NOT_EXECUTED');
  }
});
test('historical browser receipt never certifies a fresh backend or AOT build', () => {
  assert.equal(manifest.status,'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.deepEqual(Object.keys(manifest.backendResults),['java-graalvm','rs-native','rs-wasm','llvm','wasm','net-nativeaot','forge','cranelift','js']);
  for(const value of Object.values(manifest.backendResults)) assert.equal(value,'NOT_EXECUTED');
  assert.match(manifest.source.scope,/does not qualify fresh compiler source trees or native AOT/);
});
