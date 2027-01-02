/* Bounded synthetic dependency graphs: edge consumer -> dependency. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
enum { N=4, ALL=15 };
static unsigned reverse_worklist(unsigned g,unsigned changed){
    unsigned seen=changed,pending=changed;
    while(pending){
        unsigned v=0;while(!(pending&(1u<<v)))++v;
        pending&=~(1u<<v);
        for(unsigned u=0;u<N;++u)if((g&(1u<<(N*u+v)))&&!(seen&(1u<<u))){seen|=1u<<u;pending|=1u<<u;}
    }
    return seen;
}
static unsigned oracle(unsigned g,unsigned changed){
    unsigned r[N];for(unsigned i=0;i<N;++i)r[i]=((g>>(N*i))&ALL)|(1u<<i);
    for(unsigned k=0;k<N;++k)for(unsigned i=0;i<N;++i)if(r[i]&(1u<<k))r[i]|=r[k];
    unsigned out=0;for(unsigned i=0;i<N;++i)if(r[i]&changed)out|=1u<<i;
    return out;
}
static unsigned transpose(unsigned g){unsigned t=0;for(unsigned i=0;i<N;++i)for(unsigned j=0;j<N;++j)if(g&(1u<<(N*i+j)))t|=1u<<(N*j+i);return t;}
int main(void){
    uint64_t cases=0,checks=0,mutants=0,union_checks=0;
    for(unsigned g=0;g<65536;++g){
        unsigned answers[16];
        for(unsigned c=0;c<16;++c){
            unsigned a=reverse_worklist(g,c),b=oracle(g,c);answers[c]=a;
            if(a!=b||(a&c)!=c||reverse_worklist(g,a)!=a)return 1;
            ++cases;checks+=3;mutants+=reverse_worklist(transpose(g),c)!=b;
        }
        for(unsigned a=0;a<16;++a)for(unsigned b=0;b<16;++b){if(answers[a|b]!=(answers[a]|answers[b]))return 2;++union_checks;}
    }
    if(!mutants)return 3;
    printf("graphs=65536 cases=%llu checks=%llu union_checks=%llu direction_mutant=%llu\n",(unsigned long long)cases,(unsigned long long)checks,(unsigned long long)union_checks,(unsigned long long)mutants);
}
