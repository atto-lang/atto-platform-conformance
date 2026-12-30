// Raw results are retained. LLVM represents both closed and full as nullopt
// and reports repeated completion as false. Require exactly those differences.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
function rows(path) {
  const lines = readFileSync(path,'utf8').split('\n');
  assert.equal(lines.pop(),'');
  assert.equal(lines.length,24576);
  return lines;
}
const expected=rows(process.argv[2]), actual=rows(process.argv[3]);
let full=0, replay=0;
for(let i=0;i<expected.length;i++) {
  const [status,...usage]=expected[i].split(',');
  const op=(Math.floor(i/6) >> (2*(i%6))) & 3;
  let result=status;
  if(op===0 && status==='E_SPAWN_FULL') { result='closed'; full++; }
  if(op===1 && status==='E_SPAWN_STALE_PERMIT' && usage[0]==='1') { result='replay'; replay++; }
  assert.equal(actual[i],[result,...usage].join(','),'transition '+i);
}
assert.ok(full>0 && replay>0);
console.log({transitions:expected.length,full,replay});
