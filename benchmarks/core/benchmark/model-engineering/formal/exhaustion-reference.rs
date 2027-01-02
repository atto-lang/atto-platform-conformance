// Serialized reference only, not a compiler or a concurrent implementation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct State { epoch: u8, serial: u8, active: Option<(u8,u8)>, cache: Option<u8> }
#[derive(Clone, Copy)]
enum Op { Mutate, Issue, Cancel, Publish(u8), Lookup }
const OPS: [Op;7] = [Op::Mutate, Op::Issue, Op::Cancel, Op::Publish(1), Op::Publish(2), Op::Publish(3), Op::Lookup];
fn step(mut s: State, op: Op) -> Option<State> {
    match op {
        Op::Mutate => { s.epoch = s.epoch.checked_add(1).filter(|&e| e<=2)?; s.cache=None; }
        Op::Issue => { if s.active.is_some() { return None; } s.serial=s.serial.checked_add(1).filter(|&id|id<=3)?; s.active=Some((s.serial,s.epoch)); }
        Op::Cancel => { s.active.take()?; }
        Op::Publish(id) => { if s.active!=Some((id,s.epoch)) { return None; } s.cache=Some(s.epoch); s.active=None; }
        Op::Lookup => { if s.cache!=Some(s.epoch) { return None; } }
    }
    Some(s)
}
fn main() {
    let mut queue=vec![State{epoch:0,serial:0,active:None,cache:None}];
    let (mut i,mut checks,mut admitted,mut epoch_denied,mut serial_denied,mut wrong,mut stale)=(0,0,0,0,0,0,0);
    while i<queue.len() {
        let a=queue[i]; i+=1;
        for op in OPS {
            checks+=1;
            let r=step(a,op);
            if r.is_some() { admitted+=1; }
            let b=r.unwrap_or(a);
            assert!(b.epoch>=a.epoch && b.epoch<=2 && b.serial>=a.serial && b.serial<=3);
            assert!(b.cache.is_none() || b.cache==Some(b.epoch));
            if let Some((id,e))=b.active { assert!(id>0 && id<=b.serial && e<=b.epoch); }
            match op {
                Op::Mutate if a.epoch==2 => {epoch_denied+=1;assert!(r.is_none());}
                Op::Issue if a.active.is_none() && a.serial==3 => {serial_denied+=1;assert!(r.is_none());}
                Op::Publish(id) => {
                    if let Some((active,e))=a.active {
                        if id!=active {wrong+=1;assert!(r.is_none());}
                        if e!=a.epoch {stale+=1;assert!(r.is_none());}
                    }
                }
                _=>{}
            }
            if !queue.contains(&b) {queue.push(b);}
        }
    }
    assert_eq!((queue.len(),checks,admitted,epoch_denied,serial_denied,wrong,stale),(45,315,96,18,6,48,27));
    println!("states={} transitions={} accepted={} epoch_exhaustion={} serial_exhaustion={} wrong_id={} stale_epoch={}",queue.len(),checks,admitted,epoch_denied,serial_denied,wrong,stale);
}
