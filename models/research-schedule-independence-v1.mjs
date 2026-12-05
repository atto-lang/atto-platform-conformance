// Research draft: Bound schedule reduction with conservative independence oracle
// Companion to atto-spec deterministic-actor-execution-v1; not a full DPOR algorithm. Only atomic finite read/write actions.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node models/research-schedule-independence-v1.mjs
(function suite(){
 const check=(v,m)=>{if(!v)throw Error(m)};
 const intersects=(a,b)=>a.some(x=>b.includes(x));
 function independent(a,b){return !a.unknown&&!b.unknown&&a.actor!==b.actor&&!intersects(a.write,[...b.read,...b.write])&&!intersects(b.write,[...a.read,...a.write]);}
 const step=(s,a)=>({...s,[a.write[0]]:s[a.read[0]]+a.delta});
 const a={actor:1,read:["x"],write:["x"],delta:1},b={actor:2,read:["y"],write:["y"],delta:2};
 for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++){const s={x,y};check(independent(a,b),"disjoint");check(JSON.stringify(step(step(s,a),b))===JSON.stringify(step(step(s,b),a)),"commutation");}
 check(!independent(a,{...b,read:["x"]}),"read/write");check(!independent(a,{...b,write:["x"]}),"write/write");
 check(!independent(a,{...b,actor:1}),"same actor ordering");check(!independent(a,{...b,unknown:true}),"unknown effects");
})();
console.log("host model assertions passed");
