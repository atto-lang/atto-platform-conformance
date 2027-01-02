/* Serialized bounded model: nonwrapping epochs, globally unique tickets. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
enum { EMAX=2, SMAX=3, NONE=3, CAP=256, OPS=7 };
typedef struct { unsigned e,s,id,te,cache; } State;
static unsigned enc(State a){return ((((a.e*4+a.s)*4+a.id)*4+a.te)*4+a.cache);}
static int equal(State a,State b){return enc(a)==enc(b);}
static int valid(State a){return a.e<=EMAX&&a.s<=SMAX&&a.id<=a.s&&a.te<=a.e&&(a.id||a.te==0)&&(a.cache==NONE||a.cache==a.e);}
/* 0 mutate, 1 issue, 2 cancel, 3..5 present ticket 1..3, 6 lookup. */
static int transition(State a,unsigned op,State *b,unsigned mutant){
 *b=a;
 if(op==0){if(a.e==EMAX){if(mutant!=2)return 0;b->e=0;}else b->e++;b->cache=NONE;return 1;}
 if(op==1){if(a.id||a.s==SMAX)return 0;b->id=++b->s;b->te=a.e;return 1;}
 if(op==2){if(!a.id)return 0;b->id=b->te=0;return 1;}
 if(op==6)return a.cache==a.e;
 unsigned presented=op-2;
 if(!a.id||a.te!=a.e||(mutant!=1&&presented!=a.id))return 0;
 b->cache=a.e;b->id=b->te=0;return 1;
}
int main(void){State q[CAP]={{0,0,0,0,NONE}};unsigned front=0,tail=1;uint64_t checks=0,admit=0,epochDenials=0,serialDenials=0,wrong=0,stale=0,aba=0,wrap=0;
 while(front<tail){State a=q[front++];for(unsigned op=0;op<OPS;op++){State b,m;int ok=transition(a,op,&b,0);++checks;admit+=ok;
 if(!valid(b)||(!ok&&!equal(a,b))||b.e<a.e||b.s<a.s)return 1;
 if(op==0&&a.e==EMAX){++epochDenials;if(ok)return 2;if(transition(a,op,&m,2)&&m.e<a.e)++wrap;}
 if(op==1){if(!a.id&&a.s==SMAX){++serialDenials;if(ok)return 3;}if(ok&&(b.id!=a.s+1||b.te!=a.e))return 4;}
 if(op>=3&&op<=5){unsigned p=op-2;if(a.id&&p!=a.id){++wrong;if(ok)return 5;if(transition(a,op,&m,1))++aba;}if(a.id&&a.te!=a.e){++stale;if(ok)return 6;}if(ok&&(b.cache!=a.e||b.id||p!=a.id))return 7;}
 unsigned found=0;for(unsigned i=0;i<tail;i++)if(equal(q[i],b)){found=1;break;}if(!found){if(tail>=CAP)return 8;q[tail++]=b;}
 }}
 if(!epochDenials||!serialDenials||!wrong||!stale||!aba||!wrap)return 9;
 printf("states=%u transitions=%llu accepted=%llu epoch_exhaustion=%llu serial_exhaustion=%llu wrong_id=%llu stale_epoch=%llu aba_mutant=%llu wrap_mutant=%llu\n",tail,(unsigned long long)checks,(unsigned long long)admit,(unsigned long long)epochDenials,(unsigned long long)serialDenials,(unsigned long long)wrong,(unsigned long long)stale,(unsigned long long)aba,(unsigned long long)wrap);return 0;
}
