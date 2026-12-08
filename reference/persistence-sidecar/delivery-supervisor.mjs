// Trusted asynchronous host supervision. Does not run on a guest dispatcher.
import {dispatchPage} from './outbox-dispatch.mjs';
import {performance} from 'node:perf_hooks';
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const fail=code=>{throw Error(code)};
export class TransportGate {
  #limit;#timeout;#active=0;
  constructor({limit,timeoutMs}){
    if(!uint(limit)||limit<1||limit>64||!uint(timeoutMs)||timeoutMs<1||timeoutMs>30000)fail('INVALID_GATE_CONFIG');
    this.#limit=limit;this.#timeout=timeoutMs;
  }
  get active(){return this.#active}
  get available(){return this.#active<this.#limit}
  async send(transport,message,parent){
    if(parent?.aborted)fail('SEND_CANCELLED');
    if(!this.available)fail('TRANSPORT_BACKPRESSURE');
    const controller=new AbortController(),deadline=performance.now()+this.#timeout;
    let rejectWait;
    const cutoff=new Promise((_,reject)=>{rejectWait=reject});
    const cancel=()=>{controller.abort();rejectWait(Error('SEND_OUTCOME_UNKNOWN'))};
    const timer=setTimeout(cancel,this.#timeout);
    parent?.addEventListener('abort',cancel,{once:true});
    this.#active++;
    // The reservation tracks the actual transport promise, not the race.
    // An uncooperative send cannot free a slot by timing out.
    const actual=Promise.resolve().then(()=>{
      if(controller.signal.aborted||parent?.aborted||performance.now()>=deadline)fail('SEND_OUTCOME_UNKNOWN');
      return transport(message,controller.signal);
    }).then(value=>{
      this.#active--;return value;
    },err=>{this.#active--;throw err});
    try{
      const value=await Promise.race([actual,cutoff]);
      // Timers can be delayed by synchronous host work: check monotonic time
      // before returning a receipt, even when the timer callback did not run.
      if(parent?.aborted||controller.signal.aborted||performance.now()>=deadline){controller.abort();fail('SEND_OUTCOME_UNKNOWN')}
      return value;
    }finally{clearTimeout(timer);parent?.removeEventListener('abort',cancel)}
  }
}
export class DeliverySupervisor {
  #routes;#gate;#parallel;#running=false;#stopped=false;#stop=new AbortController();#offset=0;
  constructor({routes,maxConcurrent=4,timeoutMs=1000}){
    if(!Array.isArray(routes)||routes.length<1||routes.length>256||!uint(maxConcurrent)||maxConcurrent<1||maxConcurrent>64)fail('INVALID_SUPERVISOR_CONFIG');
    const seen=new Set();
    this.#routes=routes.map(r=>{
      if(!r||!r.scope||!r.provider||typeof r.send!=='function'||!uint(r.ttlMs)||r.ttlMs<=timeoutMs||r.ttlMs>86400000)fail('INVALID_ROUTE');
      const {tenantId,actor,stateName,epoch}=r.scope;
      if(![tenantId,actor,stateName,r.consumerId,r.owner].every(v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v)<=128)||!uint(epoch)||epoch<1)fail('INVALID_ROUTE');
      const key=JSON.stringify([tenantId,actor,stateName]);if(seen.has(key))fail('DUPLICATE_ROUTE');seen.add(key);
      return {config:Object.freeze({...r,scope:Object.freeze({...r.scope})}),afterVersion:0,throughVersion:undefined};
    });
    this.#parallel=maxConcurrent;this.#gate=new TransportGate({limit:maxConcurrent,timeoutMs});
  }
  get activeTransports(){return this.#gate.active}
  stop(){this.#stopped=true;this.#stop.abort()}
  async runRound({signal}={}){
    if(this.#running)fail('ROUND_ALREADY_RUNNING');
    if(this.#stopped||signal?.aborted)return {status:'stopped',results:[]};
    this.#running=true;
    const combined=signal?AbortSignal.any([signal,this.#stop.signal]):this.#stop.signal;
    const n=this.#routes.length,start=this.#offset;this.#offset=(start+1)%n;
    let next=0;const results=[];
    const work=async()=>{
      while(!combined.aborted&&next<n){
        const i=(start+next++)%n,r=this.#routes[i];
        if(!this.#gate.available){results.push({route:i,status:'backpressure'});continue;}
        try{
          const p=await dispatchPage({...r.config,afterVersion:r.afterVersion,throughVersion:r.throughVersion,signal:combined,canSend:()=>this.#gate.available,send:(m,s)=>this.#gate.send(r.config.send,m,s)});
          if(p.done){r.afterVersion=0;r.throughVersion=undefined;}else{r.afterVersion=p.afterVersion;r.throughVersion=p.throughVersion;}
          results.push({route:i,status:p.interrupted?'interrupted':'scanned',page:p});
        }catch(e){
          // No cursor advancement on provider/authorization failures. Avoid
          // unbounded retries: the caller schedules the next bounded round.
          results.push({route:i,status:'fault',code:String(e?.message??'UNKNOWN').slice(0,128)});
        }
      }
    };
    try{await Promise.all(Array.from({length:Math.min(n,this.#parallel)},work));return {status:combined.aborted?'stopped':'completed',results,activeTransports:this.#gate.active};}
    finally{this.#running=false}
  }
}
