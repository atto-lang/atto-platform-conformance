//! Bounded research model, not an Atto runtime or an API commitment.
#[cfg(test)]
mod tests {
    use loom::sync::{Arc, atomic::{AtomicUsize, Ordering::*}};
    use loom::thread;
    const GEN: usize = 15;
    fn pin(slot: usize) -> usize { 1 << (4 + slot * 4) }
    fn pins(state: usize, slot: usize) -> usize { (state >> (4 + slot * 4)) & 15 }
    struct Shared { state: AtomicUsize, data: [AtomicUsize; 2] }
    impl Shared {
        fn new() -> Self {
            Self { state: AtomicUsize::new(0), data: [AtomicUsize::new(100), AtomicUsize::new(0)] }
        }
        fn publish(&self, early: bool, relaxed: bool) -> bool {
            for _ in 0..2 {
                let old = self.state.load(Acquire);
                let generation = old & GEN;
                assert!(generation < 2);
                let next = generation + 1;
                let slot = next % 2;
                if pins(old, slot) != 0 { return false; }
                // Single writer: while inactive, no new reader can pin this slot.
                if !early { self.data[slot].store(100 + next, Relaxed); }
                let new = (old & !GEN) | next;
                if self.state.compare_exchange(old, new, if relaxed { Relaxed } else { AcqRel }, Acquire).is_ok() {
                    if early {
                        thread::yield_now();
                        self.data[slot].store(100 + next, Relaxed);
                    }
                    return true;
                }
            }
            false // bounded failure, no progress guarantee
        }
        fn read(&self, unpinned: bool) -> bool {
            for _ in 0..2 {
                let old = self.state.load(Acquire);
                let generation = old & GEN;
                let slot = generation % 2;
                if !unpinned && self.state.compare_exchange(old, old + pin(slot), AcqRel, Acquire).is_err() {
                    continue;
                }
                let expected = 100 + generation;
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");
                thread::yield_now();
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");
                if !unpinned {
                    let prior = self.state.fetch_sub(pin(slot), Release);
                    assert_eq!(pins(prior, slot), 1);
                }
                return true;
            }
            false
        }
    }
    fn concurrent(early: bool, relaxed: bool, unpinned: bool) {
        loom::model(move || {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || {
                if s.publish(early, relaxed) { let _ = s.publish(early, relaxed); }
            });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read(unpinned); });
            writer.join().unwrap();
            reader.join().unwrap();
            let end = shared.state.load(Acquire);
            assert_eq!(pins(end,0) + pins(end,1), 0);
            assert!((end & GEN) <= 2);
        });
    }
    #[test]
    fn packed_admission_acquire_release() { concurrent(false, false, false); }
    #[test]
    fn nonvacuous_two_publications_and_read() {
        loom::model(|| {
            let s = Shared::new();
            assert!(s.publish(false,false));
            assert!(s.publish(false,false));
            assert!(s.read(false));
            assert_eq!(s.state.load(Acquire),2);
        });
    }
    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_publish_before_payload() { concurrent(true, false, false); }
    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_missing_pin() { concurrent(false, false, true); }
    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_relaxed_publication() { concurrent(false, true, false); }
}

#[cfg(test)]
mod multi_reader {
    use loom::sync::{Arc, atomic::{AtomicBool, AtomicUsize, Ordering::*}};
    use loom::thread;
    const GEN_MASK: usize = 15;
    // Three-thread search is bounded to at most three preemptions. This is an
    // explicit finite exploration budget, not an all-schedules proof.
    fn bounded_model<F>(f: F)
    where F: Fn() + Send + Sync + 'static {
        let mut builder = loom::model::Builder::new();
        builder.preemption_bound = Some(3);
        builder.check(f);
    }
    fn unit(slot: usize) -> usize { 1 << (4 + 4*slot) }
    fn count(state: usize, slot: usize) -> usize { (state >> (4+4*slot)) & 15 }
    struct Shared {
        state: AtomicUsize,
        data: [AtomicUsize; 2],
        cancel: AtomicBool,
    }
    impl Shared {
        fn new() -> Self {
            Self { state: AtomicUsize::new(0), data: [AtomicUsize::new(100), AtomicUsize::new(0)], cancel: AtomicBool::new(false) }
        }
        fn pin(&self) -> Option<usize> {
            let old = self.state.load(Acquire);
            let generation = old & GEN_MASK;
            let slot = generation % 2;
            assert!(count(old, slot) < 2);
            self.state.compare_exchange(old, old + unit(slot), AcqRel, Acquire).ok().map(|_| generation)
        }
        fn read(&self, generation: usize) {
            assert_eq!(self.data[generation % 2].load(Relaxed), 100+generation, "multi-reader snapshot identity");
        }
        fn unpin(&self, generation: usize) {
            let prior = self.state.fetch_sub(unit(generation % 2), Release);
            assert!((1..=2).contains(&count(prior, generation % 2)), "pin conservation");
        }
        fn publish(&self, allow_one_pin: bool) -> bool {
            let old = self.state.load(Acquire);
            let generation = old & GEN_MASK;
            assert!(generation < 2);
            let next = generation+1;
            let slot = next%2;
            let pins = count(old, slot);
            if pins > usize::from(allow_one_pin) { return false; }
            self.data[slot].store(100+next, Relaxed);
            self.state.compare_exchange(old, (old & !GEN_MASK)|next, AcqRel, Acquire).is_ok()
        }
        fn reader(&self, cancellable: bool, early_release: bool) {
            if let Some(g) = self.pin() {
                self.read(g);
                let cancel_requested = cancellable && self.cancel.load(Acquire);
                if cancel_requested && early_release {
                    self.unpin(g);
                    self.read(g); // fault: access after surrendering the pin
                } else {
                    // An observed cancellation is only a request until actual
                    // last use. Keep our own pin, independent of the other reader.
                    self.read(g);
                    self.unpin(g);
                }
            }
        }
    }
    fn concurrent(allow_one_pin: bool, early_release: bool) {
        bounded_model(move || {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let w = thread::spawn(move || {
                if s.publish(allow_one_pin) {
                    s.cancel.store(true, Release);
                    let _ = s.publish(allow_one_pin);
                }
            });
            let s = shared.clone();
            let a = thread::spawn(move || s.reader(true, early_release));
            let s = shared.clone();
            let b = thread::spawn(move || s.reader(false, false));
            w.join().unwrap(); a.join().unwrap(); b.join().unwrap();
            let state = shared.state.load(Acquire);
            assert_eq!(count(state,0)+count(state,1),0);
        });
    }
    #[test]
    fn two_readers_and_cancellation() { concurrent(false, false); }
    #[test]
    fn two_simultaneous_pins_and_partial_retirement() {
        bounded_model(|| {
            let s = Shared::new();
            let a = s.pin().unwrap();
            let b = s.pin().unwrap();
            assert_eq!((a,b),(0,0));
            assert_eq!(count(s.state.load(Acquire),0),2);
            assert!(s.publish(false));
            s.cancel.store(true, Release);
            assert!(!s.publish(false));
            s.read(a);s.unpin(a);
            assert_eq!(count(s.state.load(Acquire),0),1);
            assert!(!s.publish(false));
            s.read(b);s.unpin(b);
            assert!(s.publish(false));
            let c=s.pin().unwrap();assert_eq!(c,2);s.read(c);s.unpin(c);
        });
    }
    #[test]
    #[should_panic(expected="multi-reader snapshot identity")]
    fn mutant_reuse_with_one_pin() { concurrent(true,false); }
    #[test]
    #[should_panic(expected="multi-reader snapshot identity")]
    fn mutant_cancellation_before_last_access() { concurrent(false,true); }
}
