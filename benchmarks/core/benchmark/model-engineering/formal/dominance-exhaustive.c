/* Independent bounded host oracle. Not an Atto compiler or Rust execution. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
enum {N=4, ALL=15};
static unsigned reach(unsigned g, unsigned forbidden) {
    unsigned seen=0, pending=1u & ~forbidden;
    while(pending) {
        unsigned v=0; while(!(pending & (1u<<v))) ++v;
        pending &= ~(1u<<v); seen |= 1u<<v;
        pending |= ((g>>(N*v))&ALL) & ~(forbidden|seen);
    }
    return seen;
}
static void fixed(unsigned g,unsigned live,unsigned d[N],int bad_union) {
    d[0]=1; for(unsigned v=1;v<N;++v) d[v]=(live&(1u<<v))?live:0;
    for(unsigned round=0;round<=N*N;++round){
        int changed=0;
        for(unsigned v=1;v<N;++v) if(live&(1u<<v)) {
            unsigned a=bad_union?0:live;
            for(unsigned p=0;p<N;++p) if((live&(1u<<p)) && (g&(1u<<(N*p+v)))) {
                if(bad_union) a|=d[p]; else a&=d[p];
            }
            a|=1u<<v; if(a!=d[v]) {d[v]=a;changed=1;}
        }
        if(!changed)return;
    }
    fputs("fixed point failed to converge\n",stderr);exit(2);
}
int main(void){
    uint64_t checks=0, live_pairs=0, mutants=0;
    for(unsigned g=0;g<65536;++g){
        unsigned live=reach(g,0), d[N], bad[N];
        fixed(g,live,d,0);fixed(g,live,bad,1);
        for(unsigned def=0;def<N;++def){
            unsigned avoid=reach(g,1u<<def);
            for(unsigned use=0;use<N;++use){
                int expected=!!(live&(1u<<use)) && !(avoid&(1u<<use));
                int actual=!!(d[use]&(1u<<def));
                if(actual!=expected){fprintf(stderr,"mismatch %u %u %u\n",g,def,use);return 1;}
                ++checks;live_pairs+=!!(live&(1u<<use));
                mutants+=(!!(bad[use]&(1u<<def))!=expected);
            }
        }
    }
    if(checks!=1048576 || !mutants)return 1;
    printf("graphs=65536 comparisons=%llu reachable_uses=%llu union_mutant_mismatches=%llu\n",(unsigned long long)checks,(unsigned long long)live_pairs,(unsigned long long)mutants);
    return 0;
}
