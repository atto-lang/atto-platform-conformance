// Bounded abstract model: no compiler/runtime refinement or database proof.
// Cancellation wins only before execution admission; after admission the
// driver may finish or fail, never retry. Zero holes must admit normally.
function checkProtocol(mutant="none"){
  let states=0,edges=0,completed=0,zero=false;
  const terminal=new Set(["cancelled","eval_failed","bind_failed","ok","exec_failed"]);
  for(let n=0;n<=12;n++){
    const initial={e:0,b:0,phase:"active",admissions:0,evals:Array(n).fill(0),binds:Array(n).fill(0)};
    const queue=[initial],seen=new Set([JSON.stringify(initial)]);
    function verify(s){
      if(s.e<0||s.b<0||s.b>s.e||s.e>n||s.e-s.b>1)throw Error("cursor bound");
      for(let i=0;i<n;i++){
        if(s.evals[i]!==Number(i<s.e)||s.binds[i]!==Number(i<s.b))throw Error("exact prefix/at-most-once");
        if(s.binds[i]>s.evals[i])throw Error("bind before evaluation");
      }
      if(s.admissions>1)throw Error("duplicate admission");
      const admitted=["executing","ok","exec_failed"].includes(s.phase);
      if(s.admissions!==Number(admitted)||admitted&&(s.e!==n||s.b!==n))throw Error("admission gate");
    }
    while(queue.length){
      const s=queue.shift();verify(s);states++;
      const next=[];
      function step(event,patch,evalAt=-1,bindAt=-1){
        const t={...s,...patch,evals:[...s.evals],binds:[...s.binds]};
        if(evalAt>=0)t.evals[evalAt]++;
        if(bindAt>=0)t.binds[bindAt]++;
        next.push([event,t]);
      }
      if(s.phase==="active"){
        step("cancel",{phase:"cancelled"});
        if(s.e===s.b&&s.e<n){
          step("eval_ok",{e:s.e+1},s.e);
          step("eval_fail",{e:s.e+1,phase:"eval_failed"},s.e);
        }
        if(s.e===s.b+1){
          step("bind_ok",{b:s.b+1},-1,s.b);
          step("bind_fail",{phase:"bind_failed"});
        }
        if(s.e===n&&s.b===n)step("admit",{phase:"executing",admissions:s.admissions+1});
        if(mutant==="early_admit"&&s.e<n)step("admit",{phase:"executing",admissions:1});
        if(mutant==="bind_first"&&s.b<n&&s.e===s.b)step("bind_ok",{b:s.b+1},-1,s.b);
        if(mutant==="repeat_eval"&&s.e>0)step("eval_ok",{},s.e-1);
      }else if(s.phase==="executing"){
        step("finish_ok",{phase:"ok"});
        step("finish_fail",{phase:"exec_failed"});
        if(mutant==="duplicate_admit")step("admit",{admissions:s.admissions+1});
      }else{
        step("stutter",{});
        if(mutant==="cancel_reopen"&&s.phase==="cancelled")step("reopen",{phase:"active"});
      }
      for(const [event,t] of next){
        edges++;verify(t);
        if(terminal.has(s.phase)&&JSON.stringify(s)!==JSON.stringify(t))throw Error("terminal state changed");
        if(event==="admit"&&s.phase!=="active")throw Error("admit after terminal/commit");
        if(event==="cancel"&&t.admissions!==0)throw Error("cancel admitted execution");
        if(t.phase==="ok"){completed++;if(n===0)zero=true;}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t);}
      }
    }
  }
  if(!zero||!completed)throw Error("vacuous model");
  return {states,edges,completed,zero};
}
const mutants = ["early_admit","bind_first","repeat_eval","duplicate_admit","cancel_reopen"];
const result = checkProtocol();
for (const mutant of mutants) {
  let killed = false;
  try { checkProtocol(mutant); } catch { killed = true; }
  if (!killed) throw Error('surviving mutant: ' + mutant);
}
console.log(JSON.stringify({ ...result, mutantsKilled: mutants.length, scope: 'ABSTRACT_BOUNDED_ONLY' }));
