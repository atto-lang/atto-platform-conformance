/* Portable host reference only. No entropy source, guest code, or crypto API. */
#include <assert.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#define U32_DOMAIN INT64_C(4294967296)
enum status { OK, INVALID_BOUND, INVALID_BUDGET, ENTROPY_UNAVAILABLE, INVALID_WORD, RETRY_EXHAUSTED };
struct result { enum status status; uint64_t value; unsigned draws; };
struct words { const int64_t *data; unsigned count, used; };
/* Exhausted test input represents an unavailable provider; negative words are invalid. */
static struct result sample(int64_t domain, int64_t bound, int budget, struct words *source) {
    struct result out = {INVALID_BOUND, 0, 0};
    if (domain < 2 || domain > U32_DOMAIN || bound < 1 || bound > domain) return out;
    out.status = INVALID_BUDGET;
    if (budget < 1 || budget > 64) return out;
    const uint64_t m = (uint64_t)domain, b = (uint64_t)bound;
    const uint64_t cutoff = m - m % b;
    while (out.draws < (unsigned)budget) {
        ++out.draws;
        if (source->used == source->count) { out.status = ENTROPY_UNAVAILABLE; return out; }
        const int64_t word = source->data[source->used++];
        if (word < 0 || word >= domain) { out.status = INVALID_WORD; return out; }
        if ((uint64_t)word < cutoff) {
            out.status = OK; out.value = (uint64_t)word % b; return out;
        }
    }
    out.status = RETRY_EXHAUSTED;
    return out;
}
static uint64_t power(uint64_t n, unsigned k) {
    uint64_t p = 1;
    while (k--) p *= n;
    return p;
}
static void check(int64_t m, int64_t b, int k, const int64_t *data, unsigned n,
                  enum status status, uint64_t value, unsigned draws, unsigned consumed) {
    struct words source = {data, n, 0};
    const struct result r = sample(m,b,k,&source);
    assert(r.status == status && r.value == value && r.draws == draws && source.used == consumed);
}
int main(void) {
    uint64_t sequences=0, combinations=0, exhausted=0;
    for (int64_t m=2; m<=8; m*=2) for (int64_t b=1; b<=m; ++b) for (int k=1; k<=4; ++k) {
        uint64_t counts[8]={0}, failures=0;
        const uint64_t total=power((uint64_t)m,(unsigned)k);
        for (uint64_t z=0; z<total; ++z) {
            uint64_t v=z;
            int64_t data[4]={0};
            for (int i=0;i<k;++i) { data[i]=(int64_t)(v%(uint64_t)m); v/=(uint64_t)m; }
            struct words source={data,(unsigned)k,0};
            const struct result r=sample(m,b,k,&source);
            assert(r.draws>=1 && r.draws<=(unsigned)k && source.used==r.draws);
            if (r.status==OK) { assert(r.value<(uint64_t)b); ++counts[r.value]; }
            else { assert(r.status==RETRY_EXHAUSTED && r.draws==(unsigned)k); ++failures; }
            ++sequences;
        }
        assert(failures==power((uint64_t)(m%b),(unsigned)k));
        uint64_t sum=failures;
        for (int64_t i=0;i<b;++i) { assert(counts[i]==counts[0]); sum+=counts[i]; }
        assert(sum==total);
        ++combinations; exhausted+=failures;
    }
    assert(sequences==38860 && combinations==56 && exhausted==188);
    const int64_t retry[]={3,2,1}, reject[]={3,3,0}, bad[]={4,0}, negative[]={-1},
        full[]={U32_DOMAIN-1}, half[]={U32_DOMAIN-1, INT64_C(2147483648)}, outside[]={U32_DOMAIN};
    check(4,3,2,retry,3,OK,2,2,2);
    check(4,3,2,reject,3,RETRY_EXHAUSTED,0,2,2);
    check(4,3,3,reject,1,ENTROPY_UNAVAILABLE,0,2,1);
    check(4,3,2,bad,2,INVALID_WORD,0,1,1);
    check(4,0,2,retry,3,INVALID_BOUND,0,0,0);
    check(4,3,0,retry,3,INVALID_BUDGET,0,0,0);
    check(4,3,65,retry,3,INVALID_BUDGET,0,0,0);
    check(4,3,3,retry+1,2,OK,2,1,1);
    check(U32_DOMAIN,U32_DOMAIN,1,full,1,OK,U32_DOMAIN-1,1,1);
    check(U32_DOMAIN,INT64_C(2147483649),2,half,2,OK,INT64_C(2147483648),2,2);
    check(U32_DOMAIN,1,1,full,1,OK,0,1,1);
    check(U32_DOMAIN,U32_DOMAIN+1,2,full,1,INVALID_BOUND,0,0,0);
    check(U32_DOMAIN,3,1,negative,1,INVALID_WORD,0,1,1);
    check(U32_DOMAIN,3,1,outside,1,INVALID_WORD,0,1,1);
    printf("HOST_ONLY sequences=%" PRIu64 " combinations=%" PRIu64 " exhausted=%" PRIu64 " controls=14\n",sequences,combinations,exhausted);
    return 0;
}
