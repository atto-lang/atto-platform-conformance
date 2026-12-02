import assert from 'node:assert/strict';
let accepted = 0, rejected = 0, minNegOne = 0, floorDifferences = 0;
function checkedRem(a, b) {
  if (b === 0) throw new RangeError('zero divisor');
  return b === -1 ? 0 : a % b;
}
for (let a = -128; a <= 127; a++) {
  for (let b = -128; b <= 127; b++) {
    if (b === 0) {
      assert.throws(() => checkedRem(a, b), RangeError);
      rejected++;
      continue;
    }
    const q = Math.trunc(a / b);
    const expected = a - q * b;
    const actual = checkedRem(a, b);
    assert.equal(actual === 0 ? 0 : actual, expected);
    assert.ok(Math.abs(actual) < Math.abs(b));
    assert.ok(actual === 0 || Math.sign(actual) === Math.sign(a));
    if (a === -128 && b === -1) minNegOne++;
    if (a - Math.floor(a / b) * b !== expected) floorDifferences++;
    accepted++;
  }
}
assert.deepEqual([accepted, rejected, minNegOne, floorDifferences], [65280, 256, 1, 31231]);
console.log(JSON.stringify({accepted, rejected, minNegOne, floorDifferences}));
