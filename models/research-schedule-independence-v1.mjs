// Research draft: Bound schedule reduction with conservative independence oracle
// Companion to atto-spec deterministic-actor-execution-v1; not a full DPOR algorithm. Only atomic finite read/write actions.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node models/research-schedule-independence-v1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 function footprints(a){if(a.kind!=="add"||!["x","y"].includes(a.cell)||!Number.isSafeInteger(a.delta)||Math.abs(a.delta)>2||!Number.isSafeInteger(a.actor))return null;return {read:[a.cell],write:[a.cell]};}
 function independent(a,b){const x=footprints(a),y=footprints(b);return !!x&&!!y&&a.actor!==b.actor&&x.write[0]!==y.write[0];}
 function step(s,a){if(!footprints(a))throw Error("unsupported action");return {...s,[a.cell]:s[a.cell]+a.delta};}
 const actions=[];for(const actor of [1,2])for(const cell of ["x","y"])for(let delta=-2;delta<=2;delta++)actions.push({kind:"add",actor,cell,delta});
 let commutes=0;for(const a of actions)for(const b of actions)if(independent(a,b))for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++){const s={x,y};check(JSON.stringify(step(step(s,a),b))===JSON.stringify(step(step(s,b),a)),"independent commutation");commutes++;}
 check(commutes===2500,"coverage count");const a=actions[0],b={...a,actor:2,cell:"y"};
 check(independent(a,b),"disjoint");check(!independent(a,{...b,cell:"x"}),"conflict");check(!independent(a,{...b,actor:1}),"same actor");check(!independent(a,{...b,kind:"foreign"}),"unknown effect");
})();
console.log("host model assertions passed");
