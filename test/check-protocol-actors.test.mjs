import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {validateCases, checkRejection, checkGuest} from '../bin/check-protocol-actors.mjs';

const expected = 'E_PROTOCOL_HANDLE';
const rejection = {status:1,stdout:'',stderr:'input.atto:4:5: error: E_PROTOCOL_HANDLE: illegal capture\n'};
test('require an unambiguous compiler diagnostic from the input',()=>{
  checkRejection(rejection,expected);
  for (const change of [
    {status:0}, {status:2}, {stdout:'emitted'},
    {stderr:'input.atto:4:5: error: E_PROTOCOL_HANDLE_EXTRA'},
    {stderr:'input.atto:4:5: error: E_OTHER E_PROTOCOL_HANDLE'},
    {stderr:'JVM error E_PROTOCOL_HANDLE'},
    {stderr:'other.atto:4:5: error: E_PROTOCOL_HANDLE'},
    {stderr:rejection.stderr+'another error'}
  ]) assert.throws(()=>checkRejection({...rejection,...change},expected));
});

test('guest success requires exact order, status and runtime identity',()=>{
  const row={exit:42,stdout:['opened','closed']};
  const result={status:42,stdout:'opened\nclosed\n',stderr:'ATTO_ENGINE interpreter\n'};
  checkGuest(result,row,'interpreter');
  checkGuest({...result,stderr:''},row,null);
  for (const change of [
    {status:0},{stdout:'closed\nopened\n'},{stdout:'opened\nclosed\nclosed\n'},
    {stderr:''},{stderr:'ATTO_ENGINE other\n'},{stderr:result.stderr+'worker failure'}
  ]) assert.throws(()=>checkGuest({...result,...change},row,'interpreter'));
});

test('pin case inventory and source bytes independently of the compiler checkout',()=>{
  const dir=mkdtempSync(join(tmpdir(),'protocol-inventory-'));
  try {
    for (const group of ['pass','reject']) mkdirSync(join(dir,group));
    const manifest={schema:'atto.protocol-actors.v1',cases:Array.from({length:61},(_,i)=>{
      const file=(i<7?'pass/':'reject/')+i+'.atto';
      writeFileSync(join(dir,file),file);
      return {file,sha256:createHash('sha256').update(file).digest('hex'),
        ...(i<7?{exit:42,stdout:['ok']}:{reject:expected})};
    })};
    assert.equal(validateCases(manifest,dir).length,61);
    const copy=structuredClone(manifest);
    copy.cases[7].reject='E_';
    assert.throws(()=>validateCases(copy,dir));
    const first=join(dir,'pass/0.atto');
    writeFileSync(first,'changed');
    assert.throws(()=>validateCases(manifest,dir));
    rmSync(first);
    assert.throws(()=>validateCases(manifest,dir));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
