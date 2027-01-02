// HOST_MICROBENCH_ONLY: preallocated logical execution frames vs actor-local free-list arena.
#include <algorithm>
#include <array>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <vector>
using U=std::uint64_t;
static void ck(bool b){if(!b)std::abort();}
static U mix(U a,U b){return (a^b)*1099511628211ULL;}
static U word(U seed,unsigned i){return mix(seed,U(i)+1);}
template<unsigned W> struct Record{std::array<U,W> capture;};
template<unsigned W> __attribute__((noinline)) void init(Record<W>& r,U seed){for(unsigned i=0;i<W;i++)r.capture[i]=word(seed,i);}
template<unsigned W> __attribute__((noinline)) U invoke(const Record<W>& r,U h){for(auto v:r.capture)h=mix(h,v);return h;}
template<unsigned W> struct Stack {
 unsigned n; std::vector<Record<W>> records; std::vector<unsigned> top;
 Stack(unsigned c,unsigned m):n(m),records(c*m),top(c){}
 void push(unsigned c,U seed){ck(top[c]<n);init(records[c*n+top[c]++],seed);}
 U pop(unsigned c,U h,bool run){ck(top[c]>0);auto& r=records[c*n+--top[c]];if(run)h=invoke(r,h);return h;}
 bool empty()const{return std::all_of(top.begin(),top.end(),[](auto x){return x==0;});}
 U bytes()const{return records.capacity()*sizeof(Record<W>)+top.capacity()*sizeof(unsigned);}
};
template<unsigned W> struct Arena {
 unsigned n; std::vector<Record<W>> records; std::vector<unsigned> top,handles,free;
 Arena(unsigned c,unsigned m):n(m),records(c*m),top(c),handles(c*m),free(c*m){for(unsigned i=0;i<free.size();i++)free[i]=unsigned(free.size()-1-i);}
 void push(unsigned c,U seed){ck(top[c]<n&&!free.empty());auto k=free.back();free.pop_back();init(records[k],seed);handles[c*n+top[c]++]=k;}
 U pop(unsigned c,U h,bool run){ck(top[c]>0);auto k=handles[c*n+--top[c]];if(run)h=invoke(records[k],h);free.push_back(k);return h;}
 bool empty()const{return free.size()==records.size()&&std::all_of(top.begin(),top.end(),[](auto x){return x==0;});}
 U bytes()const{return records.capacity()*sizeof(Record<W>)+(top.capacity()+handles.capacity()+free.capacity())*sizeof(unsigned);}
};
static unsigned count(unsigned c,unsigned m,unsigned r,bool sparse){return sparse?1+(c+r)%m:m;}
static U seed(unsigned r,unsigned c,unsigned d){return (U(r+1)<<32)|(U(c)<<16)|d;}
static bool eligible(unsigned r,unsigned c,unsigned d){return d!=0||(r+c)%3==1;} // bottom recover only on raise; remaining records are defers
struct Result{U digest,ops,invoked,peak;};
template<unsigned W,class S> Result run(S& s,unsigned c,unsigned m,unsigned rounds,bool sparse){
 U digest=1469598103934665603ULL,ops=0,invoked=0,peak=0;
 for(unsigned r=0;r<rounds;r++){
  U live=0;
  // Contexts retain live captures while other contexts register, mimicking parked receives.
  for(unsigned d=0;d<m;d++)for(unsigned i=0;i<c;i++)if(d<count(i,m,r,sparse)){s.push(i,seed(r,i,d));live++;}
  peak=std::max(peak,live);ops+=live;
  // Rotate completion order; not a global LIFO across contexts.
  for(unsigned j=0;j<c;j++){unsigned i=(j+r)%c;for(unsigned d=count(i,m,r,sparse);d>0;){--d;bool e=eligible(r,i,d);digest=s.pop(i,digest,e);invoked+=e;}}
 }
 ck(s.empty());return {digest,ops,invoked,peak};
}
template<unsigned W> Result oracle(unsigned c,unsigned m,unsigned rounds,bool sparse){
 U h=1469598103934665603ULL,ops=0,invoked=0,peak=0;
 for(unsigned r=0;r<rounds;r++){U live=0;for(unsigned i=0;i<c;i++)live+=count(i,m,r,sparse);ops+=live;peak=std::max(peak,live);
 for(unsigned j=0;j<c;j++){unsigned i=(j+r)%c;for(unsigned d=count(i,m,r,sparse);d>0;){--d;if(eligible(r,i,d)){invoked++;for(unsigned w=0;w<W;w++)h=mix(h,word(seed(r,i,d),w));}}}}
 return {h,ops,invoked,peak};
}
static void equal(Result a,Result b){ck(a.digest==b.digest&&a.ops==b.ops&&a.invoked==b.invoked&&a.peak==b.peak);}
template<unsigned W,class S> double sample(S& s,unsigned c,unsigned m,unsigned rounds,bool sparse,Result expected){auto t=std::chrono::steady_clock::now();auto a=run<W>(s,c,m,rounds,sparse);auto end=std::chrono::steady_clock::now();equal(a,expected);return std::chrono::duration<double,std::nano>(end-t).count()/double(a.ops);}
template<unsigned W> void bench(unsigned c,unsigned m,bool sparse,bool quick){
 Stack<W> a(c,m);Arena<W> b(c,m);unsigned rounds=quick?19:std::max(64u,250000u/(c*m));auto expected=oracle<W>(c,m,rounds,sparse);
 equal(run<W>(a,c,m,rounds,sparse),expected);equal(run<W>(b,c,m,rounds,sparse),expected);
 for(unsigned k=0;k<(quick?1u:9u);k++){double x,y;if(k%2){y=sample<W>(b,c,m,rounds,sparse,expected);x=sample<W>(a,c,m,rounds,sparse,expected);}else{x=sample<W>(a,c,m,rounds,sparse,expected);y=sample<W>(b,c,m,rounds,sparse,expected);}
 std::cout<<c<<','<<m<<','<<W*8<<','<<sparse<<','<<k<<','<<expected.ops<<','<<expected.invoked<<','<<expected.peak<<','<<a.bytes()<<','<<b.bytes()<<','<<x<<','<<y<<','<<expected.digest<<'\n';}
}
int main(int argc,char**){bool quick=argc>1;std::cout<<"contexts,max_handlers,capture_bytes,sparse,sample,registrations,invocations,peak_records,stack_bytes,arena_bytes,stack_ns_per_record,arena_ns_per_record,digest\n";for(unsigned c:{1u,8u,64u})for(unsigned m:{1u,8u,32u})for(bool sparse:{false,true}){bench<2>(c,m,sparse,quick);bench<8>(c,m,sparse,quick);bench<32>(c,m,sparse,quick);}}
