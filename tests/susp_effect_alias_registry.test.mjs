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
