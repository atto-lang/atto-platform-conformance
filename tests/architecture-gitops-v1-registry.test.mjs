import {readFileSync} from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/architecture-gitops-v1.json',import.meta.url),'utf8'));
function validate_registry(r){
 if(r.status!=="PROPOSED_NOT_RATIFIED"||r.version!==1||r.evidence.host_model_is_guest_evidence!==false||!r.evidence.exact_commit_tree||!r.evidence.compiler_digest||!r.evidence.positive_negative||!r.evidence.actual_steps)throw Error("evidence gate");
 if(r.backend_profiles.length!==14||new Set(r.backend_profiles).size!==14)throw Error("profile coverage");
 if(r.cases.length!==12||new Set(r.cases.map(c=>c.id)).size!==12)throw Error("case coverage");
 for(const c of r.cases){if(!c.positive||!c.negative||c.positive===c.negative)throw Error("missing controls");if(Object.keys(c.backend_results).length!==14||r.backend_profiles.some(p=>c.backend_results[p]!=="NOT_EXECUTED"))throw Error("unsupported evidence promotion")}
 return r.cases.length*r.backend_profiles.length;
}
function test_registry(r,v){
 const cells=v(r);let checks=1;
 const bads=[{...r,status:"PASSED"},{...r,backend_profiles:r.backend_profiles.slice(1)},{...r,cases:[...r.cases.slice(1),r.cases[1]]},{...r,evidence:{...r.evidence,host_model_is_guest_evidence:true}},{...r,cases:[{...r.cases[0],backend_results:{...r.cases[0].backend_results,java:"PASSED"}},...r.cases.slice(1)]}];
 for(const x of bads){let rejected=false;try{v(x)}catch{rejected=true}if(!rejected)throw Error("bad registry accepted");checks++}
 return {cells,checks};
}
console.log(test_registry(registry,validate_registry));
