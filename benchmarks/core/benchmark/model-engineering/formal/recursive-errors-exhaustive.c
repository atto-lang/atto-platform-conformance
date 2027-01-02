/* Synthetic 3-routine, 2-channel lattice; handlers cover entire routine body. */
#include <stdint.h>
#include <stdio.h>
enum { N=3, ALL=7 };
static unsigned mask_at(unsigned packed,unsigned i){return (packed>>(2*i))&3u;}
static void iterate(unsigned g,unsigned local,unsigned handlers,unsigned out[N],unsigned first[N]){
 for(unsigned i=0;i<N;i++)out[i]=0;
 for(unsigned round=0;round<=2*N;round++){
 unsigned next[N],changed=0;
 for(unsigned i=0;i<N;i++){
 unsigned s=mask_at(local,i);
 for(unsigned j=0;j<N;j++)if(g&(1u<<(N*i+j)))s|=out[j];
 next[i]=s&~mask_at(handlers,i);changed|=next[i]^out[i];
 if(round==0)first[i]=next[i];
 }
 for(unsigned i=0;i<N;i++)out[i]=next[i];
 if(!changed)return;
 }
 /* impossible for monotone 6-bit lattice; explicit failure marker */
 out[0]=4;
}
static unsigned oracle(unsigned g,unsigned local,unsigned handlers,unsigned start){
 unsigned result=0;
 for(unsigned bit=1;bit<=2;bit<<=1){
 unsigned seen=0,pending=1u<<start;
 while(pending){unsigned i=0;while(!(pending&(1u<<i)))++i;pending&=~(1u<<i);if(seen&(1u<<i))continue;seen|=1u<<i;
 if(mask_at(handlers,i)&bit)continue;
 if(mask_at(local,i)&bit){result|=bit;break;}
 pending|=((g>>(N*i))&ALL)&~seen;
 }
 }
 return result;
}
int main(void){uint64_t cases=0,mutants=0;for(unsigned g=0;g<512;g++)for(unsigned l=0;l<64;l++)for(unsigned h=0;h<64;h++){
 unsigned actual[N],first[N];iterate(g,l,h,actual,first);
 for(unsigned i=0;i<N;i++){unsigned expected=oracle(g,l,h,i);if(actual[i]!=expected)return 1;++cases;mutants+=first[i]!=expected;}
 }
 if(!mutants)return 2;printf("graphs=512 assignments=4096 routine_checks=%llu one_round_mutant=%llu\n",(unsigned long long)cases,(unsigned long long)mutants);return 0;}
