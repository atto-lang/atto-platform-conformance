// Freestanding reference lowering. Input and output words are low-first.
// mode bit 0 selects subtraction, bit 1 selects signed arithmetic.
typedef __UINT32_TYPE__ word;
_Static_assert(sizeof(void *) * __CHAR_BIT__ == ADDRESS_BITS, "ABI mismatch");

word checked(word *p, word mode) {
    word a = p[0], b = p[1], c = p[2], d = p[3];
    word sub = mode & 1;
    word lo = sub ? a - c : a + c;
    word carry = sub ? a < c : lo < a;
    word mid = sub ? b - d : b + d;
    word hi = sub ? mid - carry : mid + carry;
    word overflow;
    if (mode & 2) {
        word signs = sub ? b ^ d : ~(b ^ d);
        overflow = (signs & (hi ^ b)) >> 31;
    } else {
        overflow = sub ? (b < d || mid < carry) : (mid < b || hi < mid);
    }
    if (overflow) return 1;
    p[4] = lo;
    p[5] = hi;
    return 0;
}

#ifndef SHARED
#include "vectors.h"
unsigned run(void) {
    for (unsigned i = 0; i < sizeof cases / sizeof *cases; ++i) {
        const word *v = cases[i];
        word p[] = {v[0], v[1], v[2], v[3], 123, 456};
        if (checked(p, v[4]) != v[5] || p[4] != v[6] || p[5] != v[7])
            return i + 1;
    }
    return 0;
}
#endif
