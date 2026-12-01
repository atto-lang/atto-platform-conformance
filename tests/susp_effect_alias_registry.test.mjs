import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, sep} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const registry = JSON.parse(await readFile(
  new URL('../contracts/susp-effect-alias-v1.json',import.meta.url),'utf8'));
test('canonical suspension alias contract is nonambiguous', () => {
  assert.equal(registry.schema,'atto.susp-effect-alias.v1');
  assert.equal(registry.canonical,'susp');
  assert.deepEqual(registry.aliases,['susp','suspends','⧖','∂']);
  assert.equal(new Set(registry.aliases).size,4);
  assert.ok(registry.forbidden_aliases.includes('▽'));
  for (const alias of registry.aliases) assert.ok(!registry.forbidden_aliases.includes(alias));
  assert.ok(registry.forbidden_aliases.includes('#'));
  assert.ok(registry.effect_identity.includes('distinct'));
});
test('all required positive and negative fixtures exist and are nonempty',async() => {
  const ids = new Set();
  for (const c of registry.required_cases) {
    assert.ok(!ids.has(c.id),'duplicate case: '+c.id);
    ids.add(c.id);
    assert.ok(['pass','fail'].includes(c.kind));
    assert.ok(['frontend_parse','parse','compile','guest_jspsi'].includes(c.stage));
    if (c.kind === 'fail') {
      if (c.id === 'lookalike_triangle') {
        assert.equal(c.stage,'parse');
        assert.equal(c.expected_error,undefined);
        assert.match(c.note,/positioned lexical or syntax diagnostic; no guest artifact/);
      } else assert.match(c.expected_error,/^E_[A-Z_]+$/);
    }
    const full=resolve(root,c.path);
    assert.ok(full.startsWith(root+sep),'no escaping fixture path');
    const text=await readFile(full,'utf8');
    assert.ok(text.includes('fnc'),'fixture must declare a callable');
    assert.ok(text.trim().length>25);
  }
  assert.equal(ids.size,21);
  for (const id of ['await_short','await_long','await_hourglass','await_partial',
    'duplicate_symbol_markers','duplicate_mixed_marker','pure_hourglass','pure_partial',
    'lookalike_triangle','unicode_trivia_and_word_boundary']) assert.ok(ids.has(id),id);
});
test('unverified backends cannot be presented as passing', () => {
  for (const [name,status] of Object.entries(registry.backend_status)) {
    assert.equal(status,'NOT_EXECUTED',name);
  }
  assert.equal(registry.backend_status['rs-browser'],'NOT_EXECUTED');
  assert.match(registry.status,/NOT_EXECUTED$/);
  assert.match(registry.focused_evidence.scope,/historical two-spelling subset only/);
  assert.match(registry.focused_evidence.scope,/not been individually executed/);
  assert.ok(registry.focused_evidence.mirrored_source_test_blob_count>0);
});

test('all four suspending generator fixtures differ only in effect spelling',async() => {
  const short = await readFile(new URL('../fixtures/susp/pass/generator_effect_parse.atto',import.meta.url),'utf8');
  const long = await readFile(new URL('../fixtures/susp/pass/generator_long_effect_parse.atto',import.meta.url),'utf8');
  const noComments = source => source.split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n');
  const a = noComments(short);
  const b = noComments(long);
  assert.match(a,/pub susp fnc \*gen/);
  assert.equal(a.replace('pub susp fnc *gen','pub suspends fnc *gen'),b);
  for (const [name,alias] of [['hourglass','⧖'],['partial','∂']]) {
    const source=await readFile(new URL('../fixtures/susp/pass/generator_'+name+'_parse.atto',import.meta.url),'utf8');
    const normalize=code=>code.replace(/\s+/gu,' ').trim();
    assert.equal(normalize(a.replace('pub susp fnc *gen','pub '+alias+' fnc *gen')),normalize(noComments(source)));
  }
  assert.match(registry.evidence_rule,/Zero-step workflows are NOT_EXECUTED/);
});

function validateInventory(r) {
 const need=(ok,message)=>{if(!ok)throw new Error(message)};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const backends=['rs-browser','java','llvm','net','wasm-independent','forge','cranelift','js','hdl','atto','realtime'];
 const cases={
 await_short:['pass','guest_jspsi'],await_long:['pass','guest_jspsi'],class_and_type_parse:['pass','frontend_parse'],generator_effect_parse:['pass','frontend_parse'],generator_long_effect_parse:['pass','frontend_parse'],await_unmarked:['fail','compile','E_EFFECT'],pure_susp:['fail','compile','E_PURE'],duplicate_marker:['fail','parse','E_UNSUPPORTED'],direct_suspend_lambda:['fail','compile','E_UNSUPPORTED'],not_a_callable_type:['fail','parse','E_TYPE'],await_hourglass:['pass','guest_jspsi'],await_partial:['pass','guest_jspsi'],unicode_class_and_type_parse:['pass','frontend_parse'],generator_hourglass_parse:['pass','frontend_parse'],generator_partial_parse:['pass','frontend_parse'],duplicate_symbol_markers:['fail','parse','E_UNSUPPORTED'],duplicate_mixed_marker:['fail','parse','E_UNSUPPORTED'],pure_hourglass:['fail','compile','E_PURE'],pure_partial:['fail','compile','E_PURE'],lookalike_triangle:['fail','parse'],unicode_trivia_and_word_boundary:['pass','frontend_parse']};
 need(r.schema==='atto.susp-effect-alias.v1'&&r.version===1&&r.canonical==='susp','registry identity');
 need(eq(r.aliases,['susp','suspends','⧖','∂']),'alias inventory');
 need(eq(r.forbidden_aliases,['#','▽']),'forbidden aliases');
 need(r.status==='FOUR_ALIAS_CONTRACT_CANDIDATE_NOT_EXECUTED','registry status');
 need(eq(Object.keys(r.backend_status).sort(),backends.sort()),'backend inventory');
 need(Object.values(r.backend_status).every(s=>s==='NOT_EXECUTED'),'backend evidence promotion');
 need(eq(r.required_cases.map(c=>c.id).sort(),Object.keys(cases).sort()),'case inventory');
 for(const c of r.required_cases){
 const [kind,stage,diagnostic]=cases[c.id];
 need(c.kind===kind&&c.stage===stage,'case classification: '+c.id);
 need(c.path===`fixtures/susp/${kind}/${c.id}.atto`,'case path: '+c.id);
 need(c.expected_error===diagnostic,'case diagnostic: '+c.id);
 if(c.id==='lookalike_triangle')need(typeof c.note==='string'&&c.note.includes('positioned lexical or syntax diagnostic; no guest artifact'),'lookalike diagnostic');
 if(stage==='guest_jspsi')need(c.expected_result===42,'guest result: '+c.id);
 }
 return r.required_cases.length;
}

test('exact suspension fixture and backend inventory', () => {
  assert.equal(validateInventory(registry),21);
});

test('inventory rejects missing, substituted and falsely promoted evidence', () => {
  const mutations = [
    ["missing backend", r=>delete r.backend_status.llvm, "backend inventory"],
    ["extra backend", r=>r.backend_status.other='NOT_EXECUTED', "backend inventory"],
    ["false promotion", r=>r.backend_status.java='PASS', "backend evidence promotion"],
    ["wrong alias", r=>r.aliases[2]='▽', "alias inventory"],
    ["missing forbidden alias", r=>r.forbidden_aliases.pop(), "forbidden aliases"],
    ["missing case", r=>r.required_cases.pop(), "case inventory"],
    ["duplicate case", r=>r.required_cases[0]=JSON.parse(JSON.stringify(r.required_cases[1])), "case inventory"],
    ["substituted case", r=>r.required_cases[0].id='substitute', "case inventory"],
    ["wrong stage", r=>r.required_cases[0].stage='parse', "case classification"],
    ["wrong path", r=>r.required_cases[0].path='fixtures/susp/pass/await_long.atto', "case path"],
    ["wrong diagnostic", r=>r.required_cases.find(c=>c.id==='pure_susp').expected_error='E_EFFECT', "case diagnostic"],
    ["missing lookalike diagnostic", r=>delete r.required_cases.find(c=>c.id==='lookalike_triangle').note, "lookalike diagnostic"],
    ["wrong guest result", r=>r.required_cases[0].expected_result=41, "guest result"],
    ["false registry promotion", r=>r.status='PASS', "registry status"],
  ];
  for (const [name,mutate,expected] of mutations) {
    const r=JSON.parse(JSON.stringify(registry));
    mutate(r);
    assert.throws(()=>validateInventory(r), error=>error.message.startsWith(expected),name);
  }
});

function checkMaySuspend(r) {
  const need=(condition,message)=>{if(!condition)throw Error(message)};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  need(r.normative_spec.includes('merged PRs #284 and #427'),'normative provenance');
  need(r.effect_identity.includes('zero or more explicit suspensions'),'may-suspend semantics');
  const ready=r.required_cases.filter(c=>c.stage==='guest_jspsi');
  need(eq(ready.map(c=>c.id).sort(),['await_hourglass','await_long','await_partial','await_short']),'ready fixture inventory');
  for(const c of ready){
    need(c.expected_result===42,'ready result: '+c.id);
    need(c.expected_explicit_suspensions_min===0,'ready minimum: '+c.id);
    need(!Object.hasOwn(c,'expected_yields_min'),'obsolete physical yield: '+c.id);
    need(c.note.includes('does not certify pending/resume behavior or zero allocation'),'ready evidence scope: '+c.id);
  }
  const look=r.required_cases.find(c=>c.id==='lookalike_triangle');
  need(look.expected_diagnostic?.positioned===true&&look.expected_diagnostic?.no_guest_artifact===true&&eq(look.expected_diagnostic?.categories,['lexical','syntax']),'lookalike rejection oracle');
  return ready.length;
}

test('all four ready-operation fixtures obey may-suspend semantics',()=>assert.equal(checkMaySuspend(registry),4));

test('may-suspend oracles reject stale mandatory yield and unsupported claims',()=>{
  const mutations=[
    ["mandatory yield", r=>r.required_cases.find(c=>c.id==='await_short').expected_yields_min=1, "obsolete physical yield"],
    ["must suspend", r=>r.required_cases.find(c=>c.id==='await_long').expected_explicit_suspensions_min=1, "ready minimum"],
    ["wrong result", r=>r.required_cases.find(c=>c.id==='await_partial').expected_result=41, "ready result"],
    ["missing evidence limitation", r=>r.required_cases.find(c=>c.id==='await_hourglass').note='verified pending', "ready evidence scope"],
    ["lookalike artifact", r=>r.required_cases.find(c=>c.id==='lookalike_triangle').expected_diagnostic.no_guest_artifact=false, "lookalike rejection oracle"],
    ["unpositioned lookalike", r=>r.required_cases.find(c=>c.id==='lookalike_triangle').expected_diagnostic.positioned=false, "lookalike rejection oracle"],
    ["wrong provenance", r=>r.normative_spec='draft', "normative provenance"],
    ["must-suspend effect", r=>r.effect_identity='must suspend', "may-suspend semantics"],
  ];
  for(const [name,mutate,expected] of mutations){
    const r=JSON.parse(JSON.stringify(registry));
    mutate(r);
    assert.throws(()=>checkMaySuspend(r),error=>error.message.startsWith(expected),name);
  }
});
