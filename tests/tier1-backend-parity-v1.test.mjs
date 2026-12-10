import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const inventory=JSON.parse(readFileSync(new URL('../contracts/tier1-backend-parity-v1.json',import.meta.url),'utf8'));
function validate(m) {
  const backends = ['java','rs','llvm','net','cranelift','wasm','js','forge','wasmtime','hdl'];
  const features = ['checked-arithmetic','ownership','flattened-storage','suspension-effects','cancellation','observable-effects','compiled-guest','strict-native-aot','zero-guest-gc'];
  const exact = (a,b) => Array.isArray(a) && a.length===b.length && new Set(a).size===b.length && b.every(x=>a.includes(x));
  if (m.schema !== 'atto.tier1-parity-inventory.v1' ||
      m.policy?.initialStatus !== 'NOT_EXECUTED' ||
      m.policy?.nativeAotSeparate !== true ||
      m.policy?.guestGcSeparateFromHostGc !== true ||
      m.policy?.independentArtifactIdentity !== true) throw Error('invalid policy');
  if (!exact(m.lanes.map(x=>x.id),backends) || !exact(m.features.map(x=>x.id),features)) throw Error('invalid inventory axes');
  const artifacts = ['native-image','closed-wasm-module','linked-native-guest','native-aot','linked-native-guest','closed-wasm-module','emitted-esm','linked-native-guest','precompiled-wasm-guest','emitted-systemverilog'];
  const roles = ['jvm','wasm-emitter','native-compiler','clr','native-codegen','wasm-integration','esm-transpiler','native-compiler','wasm-runtime','hardware-compiler'];
  for (const l of m.lanes) {
    const i=backends.indexOf(l.id);
    if(l.repository !== 'atto-lang/atto-source.'+l.id || l.artifact!==artifacts[i] || l.role!==roles[i]) throw Error('backend identity mismatch');
  }
  const hdl=m.lanes.find(l=>l.id==='hdl');
  if(hdl.qualificationScope!=='synthesizable-subset-only' || hdl.executionEvidence!=='compiled RTL simulation; synthesis and equivalence reported separately; never native AOT or Wasmtime credit') throw Error('invalid HDL scope');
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
test('complete non-promoting target matrix',()=>assert.equal(validate(inventory),90));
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

test('missing HDL coverage',()=>{const m=clone();m.cells=m.cells.filter(c=>c.backend!=='hdl');assert.throws(()=>validate(m));});
test('HDL native artifact conflation',()=>{const m=clone();m.lanes.find(l=>l.id==='hdl').artifact='linked-native-guest';assert.throws(()=>validate(m));});
test('HDL scope cannot silently widen',()=>{const m=clone();m.lanes.find(l=>l.id==='hdl').qualificationScope='full-runtime';assert.throws(()=>validate(m));});
test('HDL cannot claim unexecuted native AOT',()=>{const m=clone();m.cells.find(c=>c.backend==='hdl'&&c.feature==='strict-native-aot').status='PASS';assert.throws(()=>validate(m));});

import {createHash} from 'node:crypto';
// Bind the numeric family to an independently read, immutable fixture manifest.
// This is a source candidate lock, not evidence of compiler behavior.
const numericRoot=new URL('../fixtures/numeric-guest-v1/',import.meta.url);
const numericManifestBlob='8be4f89e994a4ace92f5de0f6d4b678ab60c1797';
const numericCases=[
  {
    "id": "checked-i64-quotient",
    "path": "checked-i64-quotient.atto",
    "blob": "d7b61afd0fe074395b092aa4abaa08de4961602e",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "reject-i64-zero-divisor",
    "path": "reject-i64-zero-divisor.atto",
    "blob": "6736c0fb356074a753406efe8277aaed724892a3",
    "expected": {
      "kind": "error",
      "code": "division_by_zero"
    }
  },
  {
    "id": "reject-i64-min-overflow",
    "path": "reject-i64-min-overflow.atto",
    "blob": "aff2c8170924a3866c8e4f8ec095560148f8b9b5",
    "expected": {
      "kind": "error",
      "code": "integer_overflow"
    }
  },
  {
    "id": "reject-i64-zero-remainder",
    "path": "reject-i64-zero-remainder.atto",
    "blob": "a0325c64972b42825f6a82f5c2c941c67dcec7d1",
    "expected": {
      "kind": "error",
      "code": "division_by_zero"
    }
  },
  {
    "id": "trap-division-by-zero",
    "path": "trap-division-by-zero.atto",
    "blob": "5eee4119bb0849be397ce0bc38eac66cb8e7b020",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "trap-integer-overflow",
    "path": "trap-integer-overflow.atto",
    "blob": "44d0975d36915f7fea115c7ea3cd1bbfa8c62747",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "trap-result-no-doublewrap",
    "path": "trap-result-no-doublewrap.atto",
    "blob": "d7e536f97c703621f61959240e4e44f43d7be3fd",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-float-nan",
    "path": "ordered-float-nan.atto",
    "blob": "01079335342d403bcb42d731012588321edbc460",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-float-signed-zero",
    "path": "ordered-float-signed-zero.atto",
    "blob": "8030687c74d7243d8275451f89b96ab9757534c0",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-int-float-precision",
    "path": "ordered-int-float-precision.atto",
    "blob": "2d57f49dd16760f94bef1525b95dfc20ba654a9a",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "equality-numeric-exact",
    "path": "equality-numeric-exact.atto",
    "blob": "b09deb61e5ead17261174200cb409ed46566f053",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  }
];
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function validateNumeric(raw,load) {
  assert.equal(gitBlob(raw),numericManifestBlob,'numeric manifest drift');
  const manifest=JSON.parse(raw.toString('utf8'));
  assert.equal(manifest.status,'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.deepEqual(manifest.cases.map(({id,path,blob,expected})=>({id,path,blob,expected})),numericCases);
  for(const c of manifest.cases) {
    assert.match(c.path,/^[a-z0-9-]+\.atto$/);
    assert.equal(c.status,'not_executed');
    assert.equal(gitBlob(load(c.path)),c.blob,c.id);
  }
}
const rawNumeric=readFileSync(new URL('manifest.json',numericRoot));
const numericLoad=path=>readFileSync(new URL(path,numericRoot));
test('eleven pinned numeric candidate sources and semantic outcomes',()=>validateNumeric(rawNumeric,numericLoad));
test('reject numeric manifest drift',()=>assert.throws(()=>validateNumeric(Buffer.concat([rawNumeric,Buffer.from(' ')]),numericLoad)));
test('reject changed guest bytes',()=>assert.throws(()=>validateNumeric(rawNumeric,path=>Buffer.concat([numericLoad(path),Buffer.from(' ')]))));
