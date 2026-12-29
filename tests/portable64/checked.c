// Freestanding reference lowering. Input and output words are low-first.
// For modes 0-3, mode bit 0 selects subtraction, bit 1 selects signed arithmetic.
typedef __UINT32_TYPE__ word;
_Static_assert(sizeof(void *) * __CHAR_BIT__ == ADDRESS_BITS, "ABI mismatch");

typedef struct { word lo, hi; } pair;

static pair negate(pair x) {
    return (pair){0u - x.lo, ~x.hi + (x.lo == 0)};
}

static pair shift(pair x) {
    return (pair){x.lo << 1, (x.hi << 1) | (x.lo >> 31)};
}

// Modes 4/5 multiply, 6/7 divide, 8/9 remainder. Odd modes are signed.
// Status 1 means overflow, 2 means divisor zero. Failure preserves both words.
static word extended(word *p, word mode) {
    pair x = {p[0], p[1]}, y = {p[2], p[3]}, result = {0, 0};
    word sx = (mode & 1) & (x.hi >> 31), sy = (mode & 1) & (y.hi >> 31);
    if (sx) x = negate(x);
    if (sy) y = negate(y);
    if (mode < 6) {
        while (y.lo || y.hi) {
            if (y.lo & 1) {
                word low = result.lo + x.lo, high = result.hi + x.hi;
                if (high < result.hi || (low < result.lo && high == ~(word)0)) return 1;
                result.hi = high + (low < result.lo);
                result.lo = low;
            }
            y.lo = (y.lo >> 1) | (y.hi << 31);
            y.hi >>= 1;
            if ((x.hi >> 31) && (y.lo || y.hi)) return 1;
            x = shift(x);
        }
    } else {
        if (!(y.lo || y.hi)) return 2;
        pair rem = {0, 0};
        for (unsigned i = 0; i < 64; ++i) {
            rem = shift(rem);
            rem.lo |= x.hi >> 31;
            x = shift(x);
            result = shift(result);
            if (rem.hi > y.hi || (rem.hi == y.hi && rem.lo >= y.lo)) {
                rem.hi -= y.hi + (rem.lo < y.lo);
                rem.lo -= y.lo;
                result.lo |= 1;
            }
        }
        if (mode >= 8) {
            result = rem;
            sy = 0;
        }
    }
    if ((mode & 1) && (result.hi >> 31) &&
        (sx == sy || result.hi != ((word)1 << 31) || result.lo)) return 1;
    if (sx != sy) result = negate(result);
    p[4] = result.lo;
    p[5] = result.hi;
    return 0;
}

word checked(word *p, word mode) {
    if (mode >= 4) return extended(p, mode);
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
