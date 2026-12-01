// Abstract, source-free transition refinement.
function cancellationRefinement(){
 const ops=['borrow','release','suspend','requestCancel','endLoans','drop','finish','restart','wake:1:1','wake:1:2','wake:2:1','wake:2:2'];
 const init={epoch:1,serial:0,phase:'running',origin:null,loan:false,owned:true,held:true,drops:0};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 function project(s){
  if(s.phase==='closing')return {epoch:s.epoch,serial:s.serial,phase:s.origin,held:true};
  return {epoch:s.epoch,serial:s.serial,phase:s.phase,held:s.held};
 }
 function abstract(a,op){
  if(op==='suspend'&&a.phase==='running'&&a.serial<2)return {...a,phase:'pending',serial:a.serial+1};
  if(op.startsWith('wake:')&&a.phase==='pending'&&op===`wake:${a.epoch}:${a.serial}`)return {...a,phase:'running'};
  if(op==='finish'&&['running','pending'].includes(a.phase))return {...a,phase:'cancelled',held:false};
  if(op==='restart'&&a.phase==='cancelled'&&a.epoch<2)return {epoch:a.epoch+1,serial:0,phase:'running',held:true};
  return a;
 }
 function step(s,op,m){
  const t={...s};
  switch(op){
   case 'borrow':if(s.phase==='running'&&!s.loan)t.loan=true;break;
   case 'release':if(s.phase==='running'&&s.loan)t.loan=false;break;
   case 'suspend':if(s.phase==='running'&&s.serial<2){t.serial++;t.phase='pending';}break;
   case 'requestCancel':
    if(['running','pending'].includes(s.phase)){t.origin=s.phase;t.phase='closing';if(m==='earlyTurnRelease')t.held=false;}
    break;
   case 'endLoans':if(s.phase==='closing')t.loan=false;break;
   case 'drop':
    if(s.phase==='closing'&&(!s.loan||m==='dropLiveLoan')&&(s.owned||m==='duplicateDrop')){t.owned=false;t.drops++;}
    break;
   case 'finish':
    if(s.phase==='closing'&&(!s.owned&&!s.loan||m==='finishBeforeDrop')){t.phase='cancelled';t.origin=null;t.held=false;}
    break;
   case 'restart':
    if((s.phase==='cancelled'||m==='earlyRestart'&&s.phase==='closing')&&s.epoch<2)return {...init,epoch:s.epoch+1};
    break;
   default:{
    const [_,ep,seq]=op.split(':');
    if((s.phase==='pending'||m==='wakeClosing'&&s.phase==='closing'&&s.origin==='pending')&&(Number(ep)===s.epoch||m==='ignoreEpoch')&&(Number(seq)===s.serial||m==='ignoreSerial')){
      t.phase='running';t.origin=null;
    }
   }
  }
  return t;
 }
 function check(s){
  assert(s.held===(s.phase!=='cancelled'),'turn retained until cleanup publication');
  assert(s.drops===(s.owned?0:1),'exactly one drop per incarnation');
  assert(!s.loan||s.owned,'no destruction under a live loan');
  if(s.phase==='cancelled')assert(!s.owned&&!s.loan,'terminal cleanup complete');
  if(['running','pending'].includes(s.phase))assert(s.owned&&s.drops===0,'active incarnation owns resource');
  assert(s.phase==='closing' ? ['running','pending'].includes(s.origin):s.origin===null,'closing origin valid');
 }
 function explore(m){
  const seen=new Set(),q=[{s:init,trace:[]}];let states=0,edges=0,stutters=0,linearized=0;
  while(q.length){
   const {s,trace}=q.shift(),key=JSON.stringify(s);
   if(seen.has(key))continue;seen.add(key);states++;
   try{check(s);}catch(e){throw Error(e.message+' trace='+trace.join(','));}
   for(const op of ops){
    const t=step(s,op,m),a=project(s),b=project(t);edges++;
    try{
     check(t);
     if(s.phase==='closing'&&op.startsWith('wake:'))assert(eq(t,s),'wake after cancellation request is inert');
     if(!eq(a,b)){assert(eq(abstract(a,op),b),'abstract refinement mismatch');linearized++;}
     else stutters++;
     if(op==='finish'&&s.phase==='closing'&&(!s.owned&&!s.loan))assert(t.phase==='cancelled','completed cleanup can publish');
     if(s.phase==='cancelled'&&op!=='restart')assert(eq(s,t),'terminal incarnation absorbs events');
    }catch(e){throw Error(e.message+' trace='+[...trace,op].join(','));}
    if(!seen.has(JSON.stringify(t)))q.push({s:t,trace:[...trace,op]});
   }
  }
  return {states,edges,stutters,linearized};
 }
 const result=explore(null),counterexamples={};
 for(const m of ['earlyTurnRelease','dropLiveLoan','duplicateDrop','finishBeforeDrop','earlyRestart','wakeClosing','ignoreEpoch','ignoreSerial']){
  try{explore(m)}catch(e){counterexamples[m]=e.message}
  assert(Object.hasOwn(counterexamples,m),'undetected mutant '+m);
 }
 return {scope:'finite abstract cancellation cleanup refinement; two incarnations, two suspension tickets per incarnation, one admitted loan; no scheduler liveness or implementation proof',...result,counterexamples};
}
console.log(JSON.stringify(cancellationRefinement(),null,2));
