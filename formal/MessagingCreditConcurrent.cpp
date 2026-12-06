// Host-only bounded mailbox reference: serialized admission and completion.
// Fixed slots, charged payload bytes, one selected physical turn. No compiler claim.
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <limits>
#include <mutex>
#include <stdexcept>
#include <thread>
struct Ticket { std::uint64_t id=0; unsigned bytes=0; bool control=false; };
struct Mailbox {
    std::mutex m;
    std::array<Ticket,3> queue{};
    unsigned count=0, used=0;
    Ticket reserved{}, active{};
    std::uint64_t next=1;
    bool invariant() const {
        unsigned n=count, b=0;
        for(unsigned i=0;i<count;i++) b+=queue[i].bytes;
        if(active.id&&!active.control){++n;b+=active.bytes;}
        return count<=queue.size() && n<=3 && b==used && used<=6 &&
               (!reserved.id||reserved.control) && reserved.bytes<=2 &&
               (!active.control||(!reserved.id&&active.bytes<=2));
    }
    void verify() const {if(!invariant())throw std::logic_error("accounting");}
    Ticket admit(unsigned bytes, bool control=false){
        std::lock_guard lock(m);verify();
        if(!bytes||next==std::numeric_limits<std::uint64_t>::max())return {};
        if(control){if(bytes>2||reserved.id||active.control)return {};}
        else if(count+unsigned(active.id&&!active.control)>=3||bytes>6-used)return {};
        Ticket t{next++,bytes,control};
        if(control)reserved=t;else{queue[count++]=t;used+=bytes;}
        verify();return t;
    }
    Ticket start(){
        std::lock_guard lock(m);verify();
        if(active.id)return {};
        if(reserved.id){active=reserved;reserved={};}
        else if(count){active=queue[0];for(unsigned i=1;i<count;i++)queue[i-1]=queue[i];queue[--count]={};}
        verify();return active;
    }
    bool complete(Ticket t){
        std::lock_guard lock(m);verify();
        if(!t.id||t.id!=active.id||t.bytes!=active.bytes||t.control!=active.control)return false;
        if(!active.control)used-=active.bytes;
        active={};verify();return true;
    }
};
static unsigned checks=0;
void check(bool v){++checks;if(!v)throw std::runtime_error("check failed "+std::to_string(checks));}
int main(){
    for(unsigned round=0;round<128;round++){
        Mailbox m;
        std::array<Ticket,4> tickets{};
        std::barrier gate(4);
        std::array<std::thread,4> threads;
        for(unsigned i=0;i<4;i++)threads[i]=std::thread([&,i]{gate.arrive_and_wait();tickets[i]=m.admit(round%2?3:1);});
        for(auto& t:threads)t.join();
        unsigned accepted=0;for(auto t:tickets)accepted+=bool(t.id);
        check(accepted==(round%2?2u:3u));
        check(!m.admit(1).id);
        Ticket first=m.start();check(first.id&&!first.control);
        check(!m.admit(1).id); // active DATA retains charge and count
        check(!m.start().id);
        Ticket c=m.admit(2,true);check(c.id&&c.control);
        check(!m.admit(1,true).id);check(!m.start().id);
        check(!m.complete(c));check(m.complete(first));
        Ticket next=m.start();check(next.id==c.id);check(!m.admit(1,true).id);
        check(!m.complete(first));check(m.complete(next));check(!m.complete(next));
        unsigned drained=1;
        for(Ticket t=m.start();t.id;t=m.start()){check(!t.control);check(m.complete(t));++drained;}
        check(drained==accepted);check(m.used==0&&m.count==0&&m.invariant());
        auto last=m.admit(6);check(last.id&&m.start().id==last.id);check(!m.complete(first));check(m.complete(last));
        check(!m.admit(0).id);check(!m.admit(7).id);check(!m.admit(3,true).id);
    }
    Mailbox exhausted;exhausted.next=std::numeric_limits<std::uint64_t>::max()-1;
    auto t=exhausted.admit(1);check(t.id!=0);check(exhausted.start().id==t.id);check(exhausted.complete(t));check(!exhausted.admit(1).id);check(!exhausted.admit(1,true).id);
    std::cout<<"PASS checks="<<checks<<" producer_races=128 producer_attempts=512\n";
}
