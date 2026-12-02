import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateCheckedI64Outcome, I64_MIN, I64_MAX} from '../src/checked-i64-oracle.mjs';

const lit = n => ({op:'literal', value:String(n)});
const expr = (op, a, b) => ({op, args:[a,b]});
const ok = n => ({status:'ok', decimal:String(n)});
const fault = code => ({status:'error', code});
const abs = n => n < 0n ? -n : n;

// Independent restoring division: no division or remainder operators.
function reference(a,b,op) {
  if (b === 0n) return fault('division_by_zero');
  const dividend = abs(a), divisor = abs(b);
  let q = 0n, r = 0n;
  for (let i = 63n; i >= 0n; i--) {
    r = (r << 1n) | ((dividend >> i) & 1n);
    if (r >= divisor) { r -= divisor; q |= 1n << i; }
  }
  if ((a < 0n) !== (b < 0n)) q = -q;
  if (a < 0n) r = -r;
  const value = op === 'rem' ? r : q;
  return value < I64_MIN || value > I64_MAX ? fault('integer_overflow') : ok(value);
}

test('shared checked-i64 oracle agrees with independent quotient and remainder', () => {
  const edges = [I64_MIN,I64_MIN+1n,-(1n<<32n),-3n,-2n,-1n,0n,1n,2n,3n,1n<<32n,I64_MAX-1n,I64_MAX];
  let pairs = 0;
  function check(a,b) {
    for (const op of ['rem','div_trunc'])
      assert.deepEqual(evaluateCheckedI64Outcome(expr(op,lit(a),lit(b))),reference(a,b,op),`${op} ${a} ${b}`);
    pairs++;
  }
  for (const a of edges) for (const b of edges) check(a,b);
  let state = 0x8f3d9b01d72a4c65n;
  function next() {
    state = BigInt.asUintN(64,state ^ (state<<13n));
    state = BigInt.asUintN(64,state ^ (state>>7n));
    state = BigInt.asUintN(64,state ^ (state<<17n));
    return BigInt.asIntN(64,state);
  }
  for (let i=0;i<4096;i++) check(next(),next());
  assert.equal(pairs,4265);
});

test('nested arithmetic reports first operand fault before parent fault', () => {
  const specimens = [
    [lit(0n),ok(0n)], [lit(-1n),ok(-1n)], [lit(I64_MIN),ok(I64_MIN)],
    [expr('add',lit(I64_MAX),lit(1n)),fault('integer_overflow')],
    [expr('rem',lit(1n),lit(0n)),fault('division_by_zero')],
    [expr('div_trunc',lit(I64_MIN),lit(-1n)),fault('integer_overflow')],
  ];
  let cases=0;
  for (const op of ['rem','div_trunc']) for (const [left,l] of specimens) for (const [right,r] of specimens) {
    const expected = l.status==='error' ? l : r.status==='error' ? r : reference(BigInt(l.decimal),BigInt(r.decimal),op);
    assert.deepEqual(evaluateCheckedI64Outcome(expr(op,left,right)),expected,`${op} nested case ${cases}`);
    cases++;
  }
  assert.equal(cases,72);
});
