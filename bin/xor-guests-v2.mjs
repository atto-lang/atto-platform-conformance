// Both forms compare the forward value so an emitter that omits both
// operations cannot pass just by returning the original input.
const min = -(1n << 63n), max = ~min;
const pairs = [[min, -43n], [max, -43n], [-1n, min], [0n, max], [42n, 0n], [42n, -1n]];

export function xorGuests() {
  return pairs.flatMap(([x, mask], i) => {
    const expected = BigInt.asIntN(64, x ^ mask);
    return [
      {id: 'xor-fixed-' + i, source: `pub fnc main(): int {
      const x = ${x};
      const mask = ${mask};
      const middle = x ^^ mask;
      const back = middle ^^ mask;
      return if middle eq ${expected} then if back eq x then 42 else 1 fi else 2 fi;
    }\n`},
      {id: 'xor-mutable-' + i, source: `pub fnc main(): int {
      let int x = ${x};
      val int mask = ${mask};
      set x <- x ^^ mask;
      const middle = x;
      set x <- x ^^ mask;
      return if middle eq ${expected} then if x eq ${x} then 42 else 1 fi else 2 fi;
    }\n`}
    ];
  });
}
