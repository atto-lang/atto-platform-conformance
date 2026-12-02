import assert from 'node:assert/strict';
const MIN = -(1n << 63n), MAX = (1n << 63n) - 1n;
const abs = x => x < 0n ? -x : x;
// Independent restoring-division oracle; no division or remainder operators.
function reference(a, b) {
  if (b === 0n) return null;
  const dividend = abs(a), divisor = abs(b);
  let r = 0n;
  for (let i = 63n; i >= 0n; i--) {
    r = (r << 1n) | ((dividend >> i) & 1n);
    if (r >= divisor) r -= divisor;
  }
  return a < 0n ? -r : r;
}
function candidate(a, b) {
  if (b === 0n) return null;
  return b === -1n ? 0n : a % b;
}
let accepted = 0, rejected = 0;
function check(a, b) {
  assert.ok(a >= MIN && a <= MAX && b >= MIN && b <= MAX);
  const expected = reference(a, b), actual = candidate(a, b);
  assert.equal(actual, expected, `${a},${b}`);
  if (b === 0n) { assert.equal(actual, null); rejected++; return; }
  assert.ok(abs(actual) < abs(b));
  assert.ok(actual === 0n || (actual < 0n) === (a < 0n));
  accepted++;
}
const edges = [MIN, MIN+1n, MIN+2n, -(1n<<32n), -65536n, -3n, -2n, -1n, 0n, 1n, 2n, 3n, 65536n, 1n<<32n, MAX-2n, MAX-1n, MAX];
for (const a of edges) for (const b of edges) check(a, b);
let state = 0x8f3d9b01d72a4c65n;
function next() {
  state = BigInt.asUintN(64, state ^ (state << 13n));
  state = BigInt.asUintN(64, state ^ (state >> 7n));
  state = BigInt.asUintN(64, state ^ (state << 17n));
  return BigInt.asIntN(64, state);
}
for (let i = 0; i < 4096; i++) check(next(), next());
assert.deepEqual([accepted, rejected], [4368, 17]);
console.log(JSON.stringify({accepted, rejected, edgePairs:289, generatedPairs:4096}));
