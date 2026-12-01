#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(int argc,char **argv) {
  if(argc!=2)return 64;
  int64_t value=0;
  if(oreslang_scalar_entry(0,0,0,0,&value)!=0)return 65;
  FILE *f=fopen(argv[1],"wb");
  if(!f)return 66;
  int ok=fprintf(f,"%" PRId64 "\n",value)>0;
  int closed=fclose(f);
  return ok&&closed==0&&fflush(stdout)==0?0:67;
}
