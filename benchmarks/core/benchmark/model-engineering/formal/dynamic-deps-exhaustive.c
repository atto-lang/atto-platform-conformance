/* Synthetic three-node graphs, one consumer-row edit, input changes. */
#include <stdint.h>
#include <stdio.h>
enum { N=3, ALL=7 };
static void closure(unsigned g,unsigned r[N]) {
 for(unsigned i=0;i<N;i++) r[i]=((g>>(N*i))&ALL)|(1u<<i);
 for(unsigned k=0;k<N;k++) for(unsigned i=0;i<N;i++) if(r[i]&(1u<<k)) r[i]|=r[k];
}
static unsigned affected(const unsigned r[N],unsigned changed){unsigned a=0;for(unsigned i=0;i<N;i++) if(r[i]&changed)a|=1u<<i;return a;}
int main(void){uint64_t cases=0,retained=0,mutants=0;for(unsigned g=0;g<512;g++){
 unsigned before[N];closure(g,before);
 for(unsigned row=0;row<N;row++)for(unsigned repl=0;repl<8;repl++){
 unsigned old=(g>>(N*row))&ALL, newg=(g&~(ALL<<(N*row)))|(repl<<(N*row));unsigned after[N];closure(newg,after);
 for(unsigned inputs=0;inputs<8;inputs++){
 unsigned roots=inputs|(old!=repl?(1u<<row):0u);
 unsigned dirty=affected(before,roots)|affected(after,roots);
 unsigned bad=affected(before,inputs)|affected(after,inputs);
 for(unsigned i=0;i<N;i++){
 int unsafe=(before[i]!=after[i])||((before[i]|after[i])&inputs)!=0||(old!=repl&&((before[i]|after[i])&(1u<<row))!=0);
 if(!(dirty&(1u<<i))){++retained;if(unsafe)return 1;}
 if(!(bad&(1u<<i))&&unsafe)++mutants;
 ++cases;
 }
 }
 }
 }if(!mutants)return 2;printf("graphs=512 row_edits=12288 input_masks=8 node_checks=%llu retained=%llu omitted_edit_mutant=%llu\n",(unsigned long long)cases,(unsigned long long)retained,(unsigned long long)mutants);return 0;}
