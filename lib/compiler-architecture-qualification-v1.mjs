// Non-promoting snapshot validator. Never accepts an evidence claim.
const PROFILES=["java","llvm","net","wasm","forge","cranelift","rs","js","atto","hdl","realtime","wasmtime","rust","mini"];
const PRIVATE_PROFILES=["wasmtime","rust","mini"];
const IDS=["rust-baseline","parity-matrix","hir-mir","ownership-bang","borrow-checking","immediate-cleanup","mandatory-errors","throws-raises","result-option","mutation","named-generics","structural-inspection"];
const DEPENDENCIES={"rust-baseline":[],"parity-matrix":[],"hir-mir":["rust-baseline"],"ownership-bang":["hir-mir"],"borrow-checking":["hir-mir","ownership-bang"],"immediate-cleanup":["hir-mir","borrow-checking"],"mandatory-errors":["hir-mir"],"throws-raises":["mandatory-errors"],"result-option":["mandatory-errors","ownership-bang"],"mutation":["hir-mir","borrow-checking"],"named-generics":["hir-mir"],"structural-inspection":["hir-mir","result-option"]};
const REFERENCES={"rust-baseline":["atto-source.rs#1989","atto-source.rs#2110","atto-source.rs#2006"],"parity-matrix":["contracts/atto-source-repository-parity-audit-v1.json","contracts/atto-source-toolchain-parity-v2.json"],"hir-mir":["contracts/borrow-mir-v1/semantic-cases.json","contracts/effects-lifetimes-v1/contract.json"],"ownership-bang":["contracts/ownership-vocabulary-v1.json","contracts/ownership-capabilities-v1.json"],"borrow-checking":["contracts/borrow-check-unification-v1.json","contracts/borrow-mir-v1/semantic-cases.json"],"immediate-cleanup":["atto-platform-conformance#2004","atto-spec#752","contracts/telemetry-using-scoped-v1.json"],"mandatory-errors":["atto-source.rs#306","contracts/explicit-error-disposition-logging-v1.json"],"throws-raises":["atto-source.rs#306","contracts/effects-lifetimes-v1/contract.json"],"result-option":["atto-source.rs#55","contracts/trap-result-guest-v1.json"],"mutation":["atto-source.rs#2109","atto-spec#748"],"named-generics":["atto-platform-conformance#2009","contracts/named-generic-call-v1.json"],"structural-inspection":["atto-spec#741","contracts/structural-member-witness-v1.json"]};
export function validateSnapshot(m) {
  const deny=(why)=>{throw new Error("ARCHITECTURE_SNAPSHOT_DENIED: "+why);};
  const keys=(o,expected)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...expected].sort());
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const sha=s=>typeof s==="string"&&/^[0-9a-f]{40}$/.test(s)&&s!=="0".repeat(40);
  if(!keys(m,["schema","scope","releaseQualified","profiles","workstreams"])||m.schema!=="atto.compiler-architecture-qualification-snapshot.v1"||m.releaseQualified!==false||m.scope!=="12-workstream coordination overlay; not a replacement for normative contracts, authenticated receipts or full feature inventory")deny("header");
  if(!Array.isArray(m.profiles)||!same(m.profiles.map(p=>p?.id),PROFILES))deny("profile inventory");
  for(const p of m.profiles){
    if(!keys(p,["id","repository","observed"])||p.repository!=="atto-lang/atto-source."+p.id)deny("repository identity");
    if(PRIVATE_PROFILES.includes(p.id)){if(p.observed!==null)deny("restricted snapshot metadata");}
    else if(!keys(p.observed,["head","tree"])||!sha(p.observed.head)||!sha(p.observed.tree))deny("public snapshot");
  }
  if(!Array.isArray(m.workstreams)||!same(m.workstreams.map(w=>w?.id),IDS))deny("workstream inventory");
  let cells=0,unassessed=0,outOfScope=0;
  for(const [i,w] of m.workstreams.entries()){
    if(!keys(w,["id","priority","dependsOn","references","completion","cells"])||w.priority!==(i<9?"P0":"P1")||!same(w.dependsOn,DEPENDENCIES[w.id])||!same(w.references,REFERENCES[w.id])||typeof w.completion!=="string"||!w.completion.trim())deny("workstream contract");
    if(!keys(w.cells,PROFILES))deny("cell coverage");
    for(const p of PROFILES){
      const expected=w.id==="rust-baseline"&&p!=="rs"?"OUT_OF_WORKSTREAM_SCOPE":"UNASSESSED";
      if(w.cells[p]!==expected)deny("unsubstantiated cell state");
      cells++; if(expected==="UNASSESSED")unassessed++;else outOfScope++;
    }
  }
  return {profiles:PROFILES.length,workstreams:IDS.length,cells,unassessed,outOfScope,qualified:0};
}
export function runMutationControls(base,validate) {
 const cases=[
 ["missing profile",x=>x.profiles.pop()],
 ["duplicate profile",x=>x.profiles[1]=x.profiles[0]],
 ["repo substitution",x=>x.profiles[0].repository+="x"],
 ["mutable head",x=>x.profiles[0].observed.head="main"],
 ["zero tree",x=>x.profiles[0].observed.tree="0".repeat(40)],
 ["restricted metadata",x=>x.profiles.at(-1).observed=x.profiles[0].observed],
 ["missing task",x=>x.workstreams.pop()],
 ["priority downgrade",x=>x.workstreams[0].priority="P1"],
 ["dependency deletion",x=>x.workstreams[3].dependsOn=[]],
 ["reference deletion",x=>x.workstreams[4].references=[]],
 ["missing cell",x=>delete x.workstreams[1].cells.java],
 ["unsupported without diagnostic",x=>x.workstreams[1].cells.java="UNSUPPORTED"],
 ["compile-only fabricated",x=>x.workstreams[1].cells.java="COMPILED"],
 ["guest fabricated",x=>x.workstreams[1].cells.java="EXECUTED"],
 ["zero-step success",x=>x.workstreams[1].cells.java={state:"EXECUTED",steps:0}],
 ["out-of-scope escape",x=>x.workstreams[4].cells.java="OUT_OF_WORKSTREAM_SCOPE"],
 ["release promotion",x=>x.releaseQualified=true],
 ["unknown receipt field",x=>x.workstreams[1].receipt={passed:true}]
 ];
 for(const [name,mutate] of cases){
   const x=JSON.parse(JSON.stringify(base));mutate(x);let denied=false;
   try{validate(x);}catch(e){if(!String(e).includes("ARCHITECTURE_SNAPSHOT_DENIED:"))throw e;denied=true;}
   if(!denied)throw Error("mutation escaped: "+name);
 }
 return cases.length;
}
