/* Serialized bounded model: two workers, epochs 0..3, one cache entry. */
#include <stdio.h>
#include <stdint.h>
enum { NONE=4, STATES=500, OPS=8 };
typedef struct { unsigned epoch, cache, t[2]; } State;
/* cache and tickets: 0..3 generation, 4 absent. */
static unsigned encode(State s){return ((s.epoch*5+s.cache)*5+s.t[0])*5+s.t[1];}
static int step(State s,unsigned op,State *out,int mutant){
 *out=s;
 if(op==0){if(s.epoch==3)return 0;out->epoch++;if(mutant!=2)out->cache=NONE;return 1;}
 if(op==7)return s.cache!=NONE&&s.cache==s.epoch;
 unsigned w=(op-1)%2,kind=(op-1)/2;
 if(kind==0){if(s.t[w]!=NONE)return 0;out->t[w]=s.epoch;return 1;}
 if(kind==1){if(s.t[w]==NONE||(mutant!=1&&s.t[w]!=s.epoch))return 0;out->cache=s.t[w];out->t[w]=NONE;return 1;}
 if(s.t[w]==NONE)return 0;
 out->t[w]=NONE;return 1;
}
static int consistent(State s){return s.cache==NONE||s.cache==s.epoch;}
int main(void){
 State queue[STATES];unsigned char seen[STATES]={0};unsigned front=0,tail=1;uint64_t checks=0,accepted=0,stale=0,mutants=0,revokes=0;
 queue[0]=(State){0,NONE,{NONE,NONE}};seen[encode(queue[0])]=1;
 while(front<tail){State s=queue[front++];for(unsigned op=0;op<OPS;op++){
 State n,bad;int ok=step(s,op,&n,0);unsigned w=op>=1&&op<=6?(op-1)%2:0;
 ++checks;accepted+=ok;
 if(!ok&&encode(s)!=encode(n))return 1;
 if(n.epoch>3||n.cache>NONE||n.t[0]>NONE||n.t[1]>NONE||!consistent(n))return 2;
 for(unsigned i=0;i<2;i++)if(n.t[i]!=NONE&&n.t[i]>n.epoch)return 3;
 if(op==0&&ok){if(n.cache!=NONE||n.epoch!=s.epoch+1||n.t[0]!=s.t[0]||n.t[1]!=s.t[1])return 4;if(s.cache!=NONE){++revokes;step(s,op,&bad,2);if(!consistent(bad))++mutants;}}
 if(op==3||op==4){if(s.t[w]!=NONE&&s.t[w]!=s.epoch){++stale;if(ok)return 5;if(step(s,op,&bad,1)&&!consistent(bad))++mutants;}
 if(ok&&(s.t[w]!=s.epoch||n.t[w]!=NONE||n.cache!=s.epoch||n.t[1-w]!=s.t[1-w]))return 6;}
 unsigned id=encode(n);if(id>=sizeof seen)return 7;if(!seen[id]){seen[id]=1;if(tail>=STATES)return 8;queue[tail++]=n;}
 }}
 if(!stale||!revokes||!mutants)return 9;
 printf("states=%u transitions=%llu accepted=%llu stale_denials=%llu cache_revocations=%llu mutant_violations=%llu\n",tail,(unsigned long long)checks,(unsigned long long)accepted,(unsigned long long)stale,(unsigned long long)revokes,(unsigned long long)mutants);return 0;
}
