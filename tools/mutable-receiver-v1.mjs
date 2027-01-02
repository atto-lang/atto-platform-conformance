import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const target=process.argv[2];
assert.ok(['js','wasm'].includes(target));
const js=target==='js'?await import('../../source.js/src/program-v2.mjs'):null;
const fixture=name=>fs.readFileSync(new URL('../fixtures/mutable-receiver-v1/'+name+'.atto',import.meta.url),'utf8');
const base=fixture('updates');
const arity=js?/E_RECEIVER_ARITY/:/E_ARITY: no matching arity for 'Counter.bump'/;
const immutable=js?/E_RECEIVER_MUT/:/E_OWNERSHIP: mutable class method requires a fresh mutable owner/;
const variants=[
  ['overflow',base.replace('35','9223372036854775806'),'overflow'],
  ['seventeen-updates',base.replace('  c.bump(4);','  c.bump(4);\n'.repeat(16)),102n],
  ['boundary',base.replace('  c.bump(4);','  c.bump(4);\n'.repeat(15)),98n],
  ['renamed',base.replaceAll('Counter','Meter').replaceAll('value','total')
    .replaceAll('bump','debit').replaceAll('extra','amount').replaceAll('read','balance')
    .replace('35','91').replace('+','-').replace('(4)','(17)'),71n],
  ['extra-argument',base.replace('bump(3)','bump(3,2)'),arity],
  ['wrong-field',base.replace('return self.value','return self.missing'),js?/E_RECEIVER_FIELD: undeclared field missing/:/E_UNBOUND: class 'Counter' has no field 'missing'/],
  ['wrong-type',base.replace('new Counter','new Other'),js?/E_RECEIVER_TYPE: expected fresh Counter/:/E_UNBOUND: unknown class 'Other'/]
];
for(const [name,source,expected] of [
  ['updates',fixture('updates'),42n],['chain',fixture('chain'),51n],
  ['arity',fixture('arity'),arity],
  ['immutable',fixture('immutable'),immutable],
  ['hidden',fixture('hidden'),js?/E_RECEIVER_PRIVATE/:/E_PRIVATE: private method 'Counter.bump'/],
  ['two-instances',fixture('two-instances'),85n],
  ['two-fields',fixture('two-fields'),51n],
  ['inferred',fixture('inferred'),42n],
  ['named',fixture('named'),42n],
  ['inferred-immutable',fixture('inferred-immutable'),immutable],
  ['readonly-promise',fixture('readonly-promise'),js?/E_RECEIVER_READONLY/:/E_OWNERSHIP/],
  ...variants
]){
  if(js){
    if(expected instanceof RegExp) assert.throws(()=>js.compileProgramV2(source),expected);
    else {
      const code=js.compileProgramV2(source);
      const ir=JSON.parse(JSON.stringify(js.compileToProgramIRV2(source)));
      assert.equal(js.compileProgramIRV2(ir),code);
      const {main}=await import('data:text/javascript,'+encodeURIComponent(code));
      if(expected==='overflow') assert.throws(main,{name:'ArithmeticOverflowError'});
      else assert.equal(main(),expected);
    }
  }else{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'receiver-'));
    try {
      const input=path.join(dir,'test.atto'),output=path.join(dir,'test.wasm');
      fs.writeFileSync(input,source);
      const result=spawnSync(process.argv[3],[input,'-o',output],{encoding:'utf8',timeout:10000});
      assert.ifError(result.error);
      if(expected instanceof RegExp){
        assert.equal(result.status,1,result.stderr);
        assert.equal(result.stdout,'');
        assert.equal(fs.existsSync(output),false);
        assert.match(result.stderr,expected);
      }else{
        assert.equal(result.status,0,result.stderr);
        const mod=new WebAssembly.Module(fs.readFileSync(output));
        assert.deepEqual(WebAssembly.Module.imports(mod),[]);
        const {main,panic_code}=new WebAssembly.Instance(mod,{}).exports;
        if(expected==='overflow') {
          assert.throws(main,WebAssembly.RuntimeError);
          assert.equal(panic_code.value,1);
        }
        else assert.equal(main(),expected);
      }
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  }
  console.log('PASS',target,name);
}
