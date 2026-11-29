import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCases, requireNormalExit, hasDiagnostic } from '../bin/binding-runner-admission.mjs';
const good = {id:'valid',path:'fixtures/bindings/pass/valid.atto',kind:'pass',expected_exit:42};
const bad = {id:'reject',path:'fixtures/bindings/fail/reject.atto',kind:'fail',expected_error:'E_CONST'};
test('valid nonempty registry',()=>assert.doesNotThrow(()=>validateCases([good,bad])));
test('invalid registries are rejected',()=>{
  for (const cases of [[],null,[null],[good,good],[good,{...bad,path:good.path}],
    [{...good,id:'../escape'}],[{...good,path:'fixtures/../x.atto'}],
    [{...good,kind:'skip'}],[{...good,expected_exit:NaN}],
    [{...good,expected_error:'E_X'}],[{...bad,expected_exit:0}],[{...bad,expected_error:''}]])
    assert.throws(()=>validateCases(cases));
});
test('compiler must exit normally',()=>{
  for (const run of [{status:null,signal:'SIGKILL'},{status:null},{status:1,error:new Error('timeout')},{status:1,signal:'SIGTERM'}])
    assert.throws(()=>requireNormalExit(run));
  assert.doesNotThrow(()=>requireNormalExit({status:1,signal:null}));
  assert.doesNotThrow(()=>requireNormalExit({status:0,signal:null}));
});
test('diagnostic must match a whole token',()=>{
  assert.equal(hasDiagnostic('error[E_CONST]: runtime expression','E_CONST'),true);
  for(const s of ['E_CONST_OVERFLOW','NOT_E_CONST','E_CONST2','',null])
    assert.equal(hasDiagnostic(s,'E_CONST'),false);
});
