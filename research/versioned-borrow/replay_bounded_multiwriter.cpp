// Research-only C++17 Left-Right replay prototype: bounded operation log,
// serialized multiwriter admission, fixed reader slots. Sequentially consistent atomics.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <optional>
#include <thread>
#include <utility>
using U=uint64_t;
struct State { U a=0,b=0; friend bool operator==(const State& x,const State& y){return x.a==y.a&&x.b==y.b;} };
enum class Kind:uint8_t { add,set };
struct Op { uint8_t field; Kind kind; U value; };
static constexpr size_t MAX_LOG=8, READERS=8;
struct Batch { std::array<Op,MAX_LOG> ops{}; size_t size=0; };
static bool apply(State& s,const Batch& b){
 if(b.size==0||b.size>MAX_LOG)return false; State next=s;
 for(size_t i=0;i<b.size;i++){const auto& o=b.ops[i];if(o.field>1)return false;U& v=o.field==0?next.a:next.b;
  if(o.kind==Kind::set)v=o.value;
  else if(o.kind==Kind::add){if(o.value>UINT64_MAX-v)return false;v+=o.value;}
  else return false;
 } s=next;return true;
}
static U rng(U& x){x^=x<<13;x^=x>>7;x^=x<<17;return x;}
class Replay {
 static constexpr auto SC=std::memory_order_seq_cst;
 struct alignas(64) ReaderSlot { std::atomic<U> token{0}; };
 std::array<ReaderSlot,READERS> readers_{};
 std::atomic<U> generation_{0};std::atomic_flag writer_=ATOMIC_FLAG_INIT;
 std::array<State,2> slots_{};Batch pending_{};bool has_pending_=false;
public:
 enum class Result { ok,busy,invalid,exhausted };
 class Guard {
  Replay* owner_;size_t id_;U generation_;friend class Replay;
  Guard(Replay* r,size_t i,U g):owner_(r),id_(i),generation_(g){}
 public:
  Guard(const Guard&)=delete;Guard& operator=(const Guard&)=delete;
  Guard(Guard&& g)noexcept:owner_(std::exchange(g.owner_,nullptr)),id_(g.id_),generation_(g.generation_){}
  Guard& operator=(Guard&&)=delete;
  ~Guard(){if(owner_)owner_->readers_[id_].token.store(0,SC);}
  State snapshot()const{assert(owner_);return owner_->slots_[generation_%2];}
  U generation()const{assert(owner_);return generation_;}
 };
 Replay()=default;Replay(const Replay&)=delete;Replay& operator=(const Replay&)=delete;
 ~Replay(){for(auto& r:readers_)assert(r.token.load(SC)==0);}
 std::optional<Guard> read(size_t id){
  if(id>=READERS)return std::nullopt;U g=generation_.load(SC),empty=0;auto& t=readers_[id].token;
  if(!t.compare_exchange_strong(empty,g+1,SC,SC))return std::nullopt;
  if(generation_.load(SC)!=g){t.store(0,SC);return std::nullopt;}return Guard(this,id,g);
 }
 Result publish(const Batch& b){
  if(b.size==0||b.size>MAX_LOG)return Result::invalid;
  if(writer_.test_and_set(SC))return Result::busy;
  struct Unlock{std::atomic_flag& f;~Unlock(){f.clear(SC);}} unlock{writer_};
  U g=generation_.load(SC);if(g==UINT64_MAX-1)return Result::exhausted;
  size_t old=(g+1)%2;
  for(auto& reader:readers_){U t=reader.token.load(SC);if(t&&((t-1)%2)==old)return Result::busy;}
  if(has_pending_){State replayed=slots_[old];if(!apply(replayed,pending_)||!(replayed==slots_[g%2]))return Result::invalid;slots_[old]=replayed;has_pending_=false;}
  State candidate=slots_[old];if(!apply(candidate,b))return Result::invalid;
  slots_[old]=candidate;pending_=b;has_pending_=true;generation_.store(g+1,SC);return Result::ok;
 }
};
static Batch pair_add(U a,U b){Batch x;x.size=2;x.ops[0]={0,Kind::add,a};x.ops[1]={1,Kind::add,b};return x;}
static void deterministic(){
 Replay r;Batch too;too.size=MAX_LOG+1;assert(r.publish(too)==Replay::Result::invalid);
 Batch malformed;malformed.size=2;malformed.ops[0]={0,Kind::add,2};malformed.ops[1]={9,Kind::add,1};assert(r.publish(malformed)==Replay::Result::invalid);
 auto old=r.read(0);assert(old&&old->snapshot()==State{});
 assert(r.publish(pair_add(2,3))==Replay::Result::ok);auto cur=r.read(1);assert((cur&&cur->snapshot()==State{2,3}));
 assert(r.publish(pair_add(1,1))==Replay::Result::busy);old.reset();
 Batch ordered;ordered.size=2;ordered.ops[0]={0,Kind::set,10};ordered.ops[1]={0,Kind::add,5};
 assert(r.publish(ordered)==Replay::Result::ok);assert((cur->snapshot()==State{2,3}));cur.reset();
 auto latest=r.read(0);assert((latest&&latest->snapshot()==State{15,3}));
}
static std::optional<U> eval_field(U base,const Batch& b,unsigned field,size_t end){
 size_t last=0;bool has_set=false;U v=base;
 for(size_t i=0;i<end;i++)if(b.ops[i].field==field&&b.ops[i].kind==Kind::set){last=i;has_set=true;v=b.ops[i].value;}
 for(size_t i=has_set?last+1:0;i<end;i++)if(b.ops[i].field==field){if(b.ops[i].kind!=Kind::add||UINT64_MAX-v<b.ops[i].value)return std::nullopt;v+=b.ops[i].value;}
 return v;
}
static std::optional<State> oracle(State base,const Batch& b){
 if(b.size==0||b.size>MAX_LOG)return std::nullopt;
 for(size_t i=0;i<b.size;i++)if(b.ops[i].field>1||(b.ops[i].kind!=Kind::add&&b.ops[i].kind!=Kind::set))return std::nullopt;
 for(size_t end=1;end<=b.size;end++)for(unsigned f=0;f<2;f++)if(!eval_field(f==0?base.a:base.b,b,f,end))return std::nullopt;
 auto a=eval_field(base.a,b,0,b.size),bb=eval_field(base.b,b,1,b.size);if(!a||!bb)return std::nullopt;return State{*a,*bb};
}
static void variable_batch_differential(){
 Replay r;State expected{};U generation=0,seed=0x9abc7812,ok=0,denied=0;constexpr U cases=20000;
 for(U n=0;n<cases;n++){Batch b;b.size=1+rng(seed)%(MAX_LOG+2);
  for(size_t i=0;i<(b.size<MAX_LOG?b.size:MAX_LOG);i++){U v=rng(seed);b.ops[i].field=(v%17==0)?9:static_cast<uint8_t>(v%2);b.ops[i].kind=(v&8)?Kind::set:Kind::add;b.ops[i].value=(v%31==0)?UINT64_MAX:v%50;}
  auto old=r.read(0);assert(old&&old->snapshot()==expected&&old->generation()==generation);auto want=oracle(expected,b);auto got=r.publish(b);assert(old->snapshot()==expected);
  if(want){assert(got==Replay::Result::ok);expected=*want;++generation;++ok;}else{assert(got==Replay::Result::invalid);++denied;}
  auto latest=r.read(1);assert(latest&&latest->snapshot()==expected&&latest->generation()==generation);
 }
 assert(ok&&denied&&ok+denied==cases);
 std::printf("VARIABLE_BATCH cases=%llu accepted=%llu rejected=%llu\n",(unsigned long long)cases,(unsigned long long)ok,(unsigned long long)denied);
}
static void multiwriter_stress(){
 Replay r;std::atomic<bool> start{false},done{false};std::atomic<U> accepted{0},busy{0},sum_a{0},sum_b{0};
 constexpr unsigned WRITERS=4;constexpr U EACH=10000;std::array<std::thread,WRITERS> writers;
 for(unsigned id=0;id<WRITERS;id++)writers[id]=std::thread([&,id]{U seed=0xabcde123ULL+id*0x10203ULL;while(!start.load())std::this_thread::yield();
  for(U n=0;n<EACH;){U a=1+rng(seed)%3,b=1+rng(seed)%5;auto res=r.publish(pair_add(a,b));if(res==Replay::Result::ok){++n;++accepted;sum_a.fetch_add(a);sum_b.fetch_add(b);}else if(res==Replay::Result::busy){++busy;std::this_thread::yield();}else{assert(false&&"unexpected writer result");}}
 });
 std::array<std::thread,4> readers;std::array<U,4> counts{};
 for(size_t id=0;id<readers.size();id++)readers[id]=std::thread([&,id]{while(!start.load())std::this_thread::yield();do{auto g=r.read(id);if(g){State s=g->snapshot();assert(s.a<=WRITERS*EACH*3&&s.b<=WRITERS*EACH*5);++counts[id];}}while(!done.load());});
 start.store(true);for(auto& t:writers)t.join();done.store(true);for(auto& t:readers)t.join();
 auto final=r.read(0);assert(final&&final->generation()==WRITERS*EACH);State s=final->snapshot();assert(accepted.load()==WRITERS*EACH&&s.a==sum_a.load()&&s.b==sum_b.load());
 U reads=0;for(auto n:counts){assert(n>0);reads+=n;}
 std::printf("MULTIWRITER publications=%llu reads=%llu busy=%llu final=(%llu,%llu)\n",(unsigned long long)accepted.load(),(unsigned long long)reads,(unsigned long long)busy.load(),(unsigned long long)s.a,(unsigned long long)s.b);
}
int main(){deterministic();variable_batch_differential();multiwriter_stress();}
