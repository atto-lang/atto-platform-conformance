import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const inventory=JSON.parse(readFileSync(new URL('../contracts/tier1-backend-parity-v1.json',import.meta.url),'utf8'));
function validate(m) {
  const backends = ['java','rs','llvm','net','cranelift','wasm','js','forge','wasmtime'];
  const features = ['checked-arithmetic','ownership','flattened-storage','suspension-effects','cancellation','observable-effects','compiled-guest','strict-native-aot','zero-guest-gc'];
  const exact = (a,b) => Array.isArray(a) && a.length===b.length && new Set(a).size===b.length && b.every(x=>a.includes(x));
  if (m.schema !== 'atto.tier1-parity-inventory.v1' ||
      m.policy?.initialStatus !== 'NOT_EXECUTED' ||
      m.policy?.nativeAotSeparate !== true ||
      m.policy?.guestGcSeparateFromHostGc !== true ||
      m.policy?.independentArtifactIdentity !== true) throw Error('invalid policy');
  if (!exact(m.lanes.map(x=>x.id),backends) || !exact(m.features.map(x=>x.id),features)) throw Error('invalid inventory axes');
  const artifacts = ['native-image','closed-wasm-module','linked-native-guest','native-aot','linked-native-guest','closed-wasm-module','emitted-esm','linked-native-guest','precompiled-wasm-guest'];
  const roles = ['jvm','wasm-emitter','native-compiler','clr','native-codegen','wasm-integration','esm-transpiler','native-compiler','wasm-runtime'];
  for (const l of m.lanes) {
    const i=backends.indexOf(l.id);
    if(l.repository !== 'atto-lang/atto-source.'+l.id || l.artifact!==artifacts[i] || l.role!==roles[i]) throw Error('backend identity mismatch');
  }
  const keys=new Set();
  for(const c of m.cells) {
    if(!backends.includes(c.backend)||!features.includes(c.feature)||c.status!=='NOT_EXECUTED'||c.receipt!==null) throw Error('unqualified or unknown cell');
    if(Object.keys(c).sort().join(',')!=='backend,feature,receipt,status') throw Error('unexpected cell field');
    const k=c.backend+':'+c.feature;
    if(keys.has(k)) throw Error('duplicate cell');
    keys.add(k);
  }
  if(keys.size!==backends.length*features.length) throw Error('incomplete Cartesian coverage');
  return keys.size;
}
const clone=()=>JSON.parse(JSON.stringify(inventory));
test('complete non-promoting target matrix',()=>assert.equal(validate(inventory),81));
test("missing-cell",()=>{const m=clone();m.cells.pop();assert.throws(()=>validate(m));});
test("duplicate-cell",()=>{const m=clone();m.cells[1]=m.cells[0];assert.throws(()=>validate(m));});
test("fake-pass",()=>{const m=clone();m.cells[0].status='PASS';assert.throws(()=>validate(m));});
test("fake-receipt",()=>{const m=clone();m.cells[0].receipt={steps:0};assert.throws(()=>validate(m));});
test("unknown-backend",()=>{const m=clone();m.cells[0].backend='unknown';assert.throws(()=>validate(m));});
test("unknown-feature",()=>{const m=clone();m.cells[0].feature='unknown';assert.throws(()=>validate(m));});
test("missing-backend",()=>{const m=clone();m.lanes.pop();assert.throws(()=>validate(m));});
test("duplicate-feature",()=>{const m=clone();m.features[1]=m.features[0];assert.throws(()=>validate(m));});
test("swapped-artifact",()=>{const m=clone();m.lanes[1].artifact='linked-native-guest';assert.throws(()=>validate(m));});
test("host-as-compiler",()=>{const m=clone();m.lanes[8].role='native-compiler';assert.throws(()=>validate(m));});
test("forged-extra-claim",()=>{const m=clone();m.cells[0].qualified=true;assert.throws(()=>validate(m));});
test("gc-conflation",()=>{const m=clone();m.policy.guestGcSeparateFromHostGc=false;assert.throws(()=>validate(m));});
test("aot-conflation",()=>{const m=clone();m.policy.nativeAotSeparate=false;assert.throws(()=>validate(m));});
