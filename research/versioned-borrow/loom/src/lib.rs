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
