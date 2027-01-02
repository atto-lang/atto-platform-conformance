// Execute the Graal checkout's Truffle nodes, never its inherited Java emitter.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';

export function truffleSession({run,tmp,db,dir,digest}) {
  const cp=process.env.ATTO_TRUFFLE_CP, java=process.env.JAVA||'java';
  const checker=process.env.ATTO_SESSION_CHECKER;
  assert(cp && cp.split(':').every(isAbsolute) && checker && isAbsolute(checker));
  const classes=join(tmp,'truffle');
  run(java,['-m','jdk.compiler/com.sun.tools.javac.Main','-Xlint:all','-Werror','-proc:none',
    '-cp',cp,'-d',classes,join(dir,'native-deps/archive/ArchiveRoot.java')]);
  const prefix=['-Dtruffle.UseFallbackRuntime=true','-cp',classes+':'+cp,'atto.archive.ArchiveRoot',digest];
  const invoke=(plan,args,data,deny)=>run(java,[...prefix,plan,...args],data,deny,db,false,
    /^archive-session-v1 runtime=Interpreted target=com\.oracle\.truffle\.[\w.]+\n$/);

  const empty=Buffer.alloc(0), marker=join(db,'manager-started');
  const host=['regular','archive_store','session_blocking',digest,join(tmp,'probe'),
    join(tmp,'manifest'),join(tmp,'helper'),join(tmp,'store'),'0'];
  // Reject forged plans before even the feature probe.
  for (const bad of ['','a00r01','a00s00r01','p00r00','p00p00a00r02','p00c00a00s02r03',
                     'a00r00a00','a00'.repeat(65)+'r00']) {
    invoke(bad,host,empty,true);
    assert(!existsSync(marker),bad);
  }
  const trace=join(db,'trace'), manager=join(tmp,'dialogue');
  // Drive the real interpreter through both recoverable and broken replies.
  // Echo an operation trace before replying so retries are observable.
  const plan='p00a00s01r02';
  for (const [fault,expected] of [['none','8152674'],['append','815274'],['verify','8152674'],
       ['close','8152674'],['lost-close','815267'],['malformed','81526'],['trailing','8152674']]) {
    writeFileSync(trace,'');
    writeFileSync(manager,`#!${process.execPath}
const fs=require('node:fs');
const fault=${JSON.stringify(fault)};
function read(n) {
  const buf=Buffer.alloc(n);
  for(let off=0;off<n;) {
    const k=fs.readSync(0,buf,off,n-off,null);
    if(!k) process.exit(off?1:0);
    off+=k;
  }
  return buf;
}
while(true) {
  const size=read(4).readUInt32LE();
  if(size>17) process.exit(11);
  const frame=read(size), op=frame[0];
  fs.appendFileSync('trace',String(op));
  if((op===6||op===7)&&frame.readBigUInt64LE(1)!==13n) process.exit(12);
  if(op===6 && frame.readBigUInt64LE(9)!==41n) process.exit(13);
  if(op===7 && fault==='lost-close') process.exit(0);
  if(op===6 && fault==='malformed') fs.writeSync(1,'0 00\\n');
  else if(fault===({2:'append',6:'verify',7:'close'})[op]) fs.writeSync(1,'6 0\\n');
  else fs.writeSync(1,'0 '+(({5:13,2:41,6:0})[op]??1)+'\\n');
  if(op===4 && fault==='trailing') fs.writeSync(1,'x');
}`,{mode:0o700});
    const output=invoke(plan,host.with(4,manager),empty,fault!=='none');
    if (fault==='none') assert.equal(output,'0\n');
    assert.equal(readFileSync(trace,'utf8'),expected,fault);
  }
  // The manager replaces itself with the worker. Its PID must be gone when
  // the timed-out Truffle guest returns, even while blocked in a frame read.
  const stalled=join(tmp,'stalled');
  writeFileSync(stalled,'#!/bin/sh\necho $$ > pid\nexec /bin/sleep 60\n',{mode:0o700});
  const start=Date.now();
  invoke(plan,host.with(4,stalled),empty,true);
  const elapsed=Date.now()-start;
  const pid=Number(readFileSync(join(db,'pid'),'utf8'));
  assert(Number.isInteger(pid) && pid>0);
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
  assert(elapsed>=14000 && elapsed<45000,'unexpected worker deadline: '+elapsed);
  console.log('Truffle JVM interpreter verified plan admission, 7 worker dialogues and timeout reaping');
  return {checker,bind(raw) {
    assert.match(raw.toString(),/^(?:[apcsv][0-9]{2}){1,64}r[0-9]{2}\n$/);
    return (args,input,deny)=>invoke(raw.toString().trim(),args,input,deny);
  }};
}
