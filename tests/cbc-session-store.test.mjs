import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sessionStore} from '../verification/cbc-session-store.mjs';

const m={actor:77n,incarnation:3n,operation:97n,epoch:(1n<<64n)-1n};
if(process.argv[2]==='settle'){
  const db=sessionStore(process.argv[3]);
  const won=db.settle({...m,decision:process.argv[4]});
  // Exit immediately after durable UPDATE, without a graceful close or ACK.
  process.exit(won?0:2);
} else test('separate processes contend for a durable fenced decision',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-cbc-')), path=join(dir,'store.db');
  const contend=decision=>new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[fileURLToPath(import.meta.url),'settle',path,decision],
      {stdio:'inherit',timeout:15000});
    p.once('error',reject);
    p.once('exit',code=>[0,2].includes(code)?resolve(code===0?decision:null):reject(new Error('child '+code)));
  });
  try {
    const db=sessionStore(path);
    const old={...m,epoch:m.epoch-1n};
    try {
      assert.ok(db.admit(old));
      assert.ok(db.recover(m));
      assert.equal(db.recover(old),false);
      assert.equal(db.settle({...old,decision:'commit'}),false);
      assert.equal(db.settle({...m,incarnation:2n,decision:'abort'}),false);
      assert.throws(()=>db.recover({...m,epoch:m.epoch+1n}),RangeError);
    } finally {db.close();}
    const winners=(await Promise.all(Array.from({length:8},(_,i)=>contend(i%2?'commit':'abort')))).filter(Boolean);
    assert.equal(winners.length,1);
    const reopened=sessionStore(path);
    try {
      assert.equal(reopened.decision(m),winners[0]);
      assert.equal(reopened.admit(m),false);
      assert.equal(reopened.settle({...m,decision:'abort'}),false);
      assert.equal(reopened.settle({...m,decision:'commit'}),false);
      assert.ok(reopened.admit({...m,incarnation:4n}));
    } finally {reopened.close();}
  } finally {rmSync(dir,{recursive:true,force:true});}
});
