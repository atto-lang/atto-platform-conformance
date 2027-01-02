import { module_graph } from './module-graph.mjs';
function check_graphs() {
  let n=0;
  for (const count of [2,100,1000,10000]) for (const seed of [1,42,4294967295]) {
    const g=module_graph(count,seed), h=module_graph(count,seed);
    if(JSON.stringify(g)!==JSON.stringify(h)||g.files.length!==count||g.entries.length!==count-1) throw Error('shape/determinism');
    const map=new Map(g.files.map(f=>[f.path,f.source]));
    if(map.size!==count) throw Error('duplicate files');
    const shared=Number(/= (\d+);/.exec(map.get('config.atto'))[1]);
    for(const e of g.entries) {
      const match=/from "\.\/config\.atto";.*return shared_value \+ (\d+);/.exec(map.get(e.path));
      if(!match||e.depends_on.length!==1||e.depends_on[0]!=='config.atto'||e.expected!==shared+Number(match[1])||e.expected>118) throw Error('incorrect dependency or value');
      n++;
    }
  }
  for(const args of [[1,1],[10001,1],[2,0],[2,4294967296]]) {
    let fail=false; try{module_graph(...args)}catch{fail=true} if(!fail) throw Error('bad bounds admitted');
  }
  return n;
}
console.log(`validated connected entry rows: ${check_graphs()}`);
