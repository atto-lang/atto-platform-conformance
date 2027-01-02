import { generate_corpus } from './scalar-corpus.mjs';
function verify_corpus(generate) {
  let checks = 0;
  const check = (ok, what) => { if (!ok) throw Error(what); checks++; };
  const rejects = (count, seed) => { let failed = false; try { generate(count,seed); } catch(e) { failed = e instanceof RangeError; } check(failed,'invalid input'); };
  for (const count of [1,100,1000,10000]) {
    const a = generate(count,42), b = generate(count,42);
    check(a.length === count,'count');
    check(JSON.stringify(a) === JSON.stringify(b),'determinism');
    check(new Set(a.map(x=>x.path)).size === count,'unique paths');
    check(JSON.stringify(a) !== JSON.stringify(generate(count,43)),'seed sensitivity');
    check(a.every(x=>{
      const m = /^pub fnc main\(\): int \{ return \((\d+) \+ (\d+)\) \* (\d+); \}\n$/.exec(x.source);
      return m && x.expected === (Number(m[1])+Number(m[2]))*Number(m[3]) && x.expected >= 0 && x.expected < 200000;
    }),'independent arithmetic oracle');
  }
  for (const [n,s] of [[0,1],[10001,1],[1,0],[1,4294967296],[1,1.5],[1.5,1],[NaN,1],['1',1]]) rejects(n,s);
  return checks;
}
console.log('passed assertions:', verify_corpus(generate_corpus));
