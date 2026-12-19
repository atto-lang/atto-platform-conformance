// MODEL_ONLY: checker for supplied facts, not a compiler extraction or runtime proof.
// The consumer must authenticate complete typed facts separately; a certificate cannot supply them.
export function checkCapacityCertificate(facts, cert) {
  const deny = reason => ({accepted:false,scope:'MODEL_ONLY',reason});
  const own = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
    Object.keys(o).length === keys.length && keys.every(k=>Object.hasOwn(o,k));
  const id = x => typeof x === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(x);
  const nat = x => Number.isSafeInteger(x) && x >= 0;
  const bounded = x => Array.isArray(x) && x.length <= 64;
  if (!own(facts,['schema','profile','resources','tasks']) ||
      facts.schema !== 'atto.progress.facts.v1' ||
      facts.profile !== 'closed-atomic-bundle-dag' ||
      !bounded(facts.resources) || !bounded(facts.tasks) || !facts.tasks.length)
    return deny('FACT_SHAPE_OR_PROFILE');
  const capacity = new Map(), tasks = new Map();
  for (const r of facts.resources) {
    if (!own(r,['id','capacity']) || !id(r.id) || capacity.has(r.id) || !nat(r.capacity))
      return deny('RESOURCE');
    capacity.set(r.id,r.capacity);
  }
  for (const t of facts.tasks) {
    if (!own(t,['id','prerequisites','bundle']) || !id(t.id) || tasks.has(t.id) ||
        !bounded(t.prerequisites) || !bounded(t.bundle)) return deny('TASK');
    tasks.set(t.id,t);
  }
  for (const t of tasks.values()) {
    if (new Set(t.prerequisites).size !== t.prerequisites.length ||
        t.prerequisites.some(p=>!tasks.has(p) || p===t.id)) return deny('PREREQUISITE');
    const used = new Set();
    for (const b of t.bundle) {
      if (!own(b,['resource','units']) || !capacity.has(b.resource) ||
          used.has(b.resource) || !nat(b.units) || !b.units || b.units>capacity.get(b.resource))
        return deny('BUNDLE');
      used.add(b.resource);
    }
  }
  if (!own(cert,['schema','ranks']) || cert.schema !== 'atto.progress.capacity-certificate.v1' ||
      !bounded(cert.ranks) || cert.ranks.length!==tasks.size) return deny('CERT_SHAPE');
  const ranks = new Map();
  for (const r of cert.ranks) {
    if (!own(r,['task','rank']) || !tasks.has(r.task) || ranks.has(r.task) ||
        !nat(r.rank) || r.rank >= tasks.size) return deny('RANK_DOMAIN');
    ranks.set(r.task,r.rank);
  }
  for (const t of tasks.values()) for (const p of t.prerequisites)
    if (ranks.get(p)>=ranks.get(t.id)) return deny('RANK_EDGE');
  return {accepted:true,scope:'MODEL_ONLY',profile:facts.profile,transitionBound:2*tasks.size};
}

function qualify(check) {
  const eq=(a,b,msg)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg+': '+JSON.stringify(a)+' != '+JSON.stringify(b))};
  const ids=['a','b','c'];
  const base={schema:'atto.progress.facts.v1',profile:'closed-atomic-bundle-dag',
    resources:[{id:'r',capacity:1}],tasks:ids.map(id=>({id,prerequisites:[],bundle:[{resource:'r',units:1}]}))};
  const proof={schema:'atto.progress.capacity-certificate.v1',ranks:ids.map((task,rank)=>({task,rank}))};
  const clone=x=>JSON.parse(JSON.stringify(x));
  eq(check(base,proof).accepted,true,'valid');
  const negative=[
    (f,c)=>f.profile='open',
    (f,c)=>f.tasks[0].external=true,
    (f,c)=>f.resources.push({id:'r',capacity:1}),
    (f,c)=>f.resources[0].capacity=-1,
    (f,c)=>f.resources[0].capacity=Number.MAX_SAFE_INTEGER+1,
    (f,c)=>f.tasks[0].bundle[0].units=2,
    (f,c)=>f.tasks[0].bundle[0].resource='missing',
    (f,c)=>f.tasks[0].bundle.push({resource:'r',units:1}),
    (f,c)=>f.tasks[0].prerequisites=['missing'],
    (f,c)=>f.tasks[0].prerequisites=['a'],
    (f,c)=>f.tasks[1].prerequisites=['a','a'],
    (f,c)=>f.tasks.push(clone(f.tasks[0])),
    (f,c)=>c.ranks.pop(),
    (f,c)=>c.ranks[0].task='b',
    (f,c)=>c.ranks[0].rank=3,
    (f,c)=>c.ranks[0].rank=0.5,
    (f,c)=>f.tasks[0].prerequisites=['b'],
    (f,c)=>{f.tasks[0].prerequisites=['b'];f.tasks[1].prerequisites=['a']},
    (f,c)=>c.scope='COMPILED_GUEST',
    (f,c)=>c.ranks[0].task='__proto__',
  ];
  for(const mutate of negative){const f=clone(base),c=clone(proof);mutate(f,c);eq(check(f,c).accepted,false,'mutation');}
  let graphs=0,certificates=0,dag=0,accepted=0;
  const edges=ids.flatMap((a,i)=>ids.filter(b=>b!==a).map(b=>[a,b]));
  for(let mask=0;mask<64;mask++){
    const f=clone(base);
    for(let k=0;k<edges.length;k++)if(mask&(1<<k)){
      const [a,b]=edges[k];f.tasks[ids.indexOf(a)].prerequisites.push(b);
    }
    // Independent oracle: eliminate prerequisite-free remaining tasks.
    const remaining=new Set(ids);
    for(let k=0;k<ids.length;k++)for(const t of f.tasks)
      if(t.prerequisites.every(p=>!remaining.has(p)))remaining.delete(t.id);
    let found=false;
    for(let a=0;a<3;a++)for(let b=0;b<3;b++)for(let c=0;c<3;c++){
      const p=clone(proof);[a,b,c].forEach((v,i)=>p.ranks[i].rank=v);
      const result=check(f,p);certificates++;
      if(result.accepted){found=true;accepted++;eq(result.transitionBound,6,'bound');}
    }
    eq(found,remaining.size===0,'certificate existence iff DAG');
    if(found)dag++;graphs++;
  }
  return {scope:'MODEL_ONLY',graphs,certificates,dag,accepted,negative:negative.length};
}

export function qualifyCapacityCertificate(){return qualify(checkCapacityCertificate);}
