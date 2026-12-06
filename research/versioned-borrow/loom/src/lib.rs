//! Bounded Loom model for packed versioned-borrow reader pins and publication.
//! Research model only: not the production runtime, compiler, or a liveness proof.
#[cfg(test)]
mod tests {
    use loom::sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::*},
        Arc,
    };
    use loom::thread;

    const GEN_MASK: usize = 0x0f;
    const PIN_SHIFT: usize = 4;
    const PIN_BITS: usize = 4;
    const MAX_PINS: usize = (1 << PIN_BITS) - 1;
    const MAX_GENERATION: usize = 2;

    fn pin(slot: usize) -> usize { 1 << (PIN_SHIFT + slot * PIN_BITS) }
    fn pins(state: usize, slot: usize) -> usize {
        (state >> (PIN_SHIFT + slot * PIN_BITS)) & MAX_PINS
    }

    struct Shared {
        // Low nibble is generation; following nibbles are per-slot reader counts.
        state: AtomicUsize,
        data: [AtomicUsize; 2],
        // The reference runtime's multiwriter admission gate must be modeled too.
        writer: AtomicBool,
    }

    impl Shared {
        fn new() -> Self {
            Self {
                state: AtomicUsize::new(0),
                data: [AtomicUsize::new(100), AtomicUsize::new(0)],
                writer: AtomicBool::new(false),
            }
        }

        fn generation(&self) -> usize { self.state.load(SeqCst) & GEN_MASK }

        fn publish(&self, early: bool, relaxed: bool) -> bool {
            // try-lock: caller retries on false; this gate prevents two writers from
            // staging into the same inactive buffer and publishing a stale candidate.
            if self.writer.compare_exchange(false, true, Acquire, Relaxed).is_err() {
                return false;
            }
            let result = self.publish_locked(early, relaxed);
            self.writer.store(false, Release);
            result
        }

        fn publish_locked(&self, early: bool, relaxed: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(SeqCst);
                let generation = old & GEN_MASK;
                if generation >= MAX_GENERATION {
                    return false; // saturation is fail-closed, never wraps
                }
                let next = generation + 1;
                let slot = next % 2;
                if pins(old, slot) != 0 {
                    return false;
                }

                // The inactive payload must be complete before publication.
                if !early {
                    self.data[slot].store(100 + next, Relaxed);
                }
                let new = (old & !GEN_MASK) | next;
                let success = if relaxed {
                    self.state.compare_exchange(old, new, Relaxed, Relaxed).is_ok()
                } else {
                    self.state.compare_exchange(old, new, AcqRel, Acquire).is_ok()
                };
                if success {
                    if early {
                        thread::yield_now();
                        self.data[slot].store(100 + next, Relaxed);
                    }
                    return true;
                }
            }
            false // bounded retries; no wait-free or starvation-freedom claim
        }

        fn read(&self, missing_pin: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(Acquire);
                let generation = old & GEN_MASK;
                let slot = generation % 2;

                if !missing_pin {
                    if pins(old, slot) == MAX_PINS {
                        return false; // pin-counter saturation fails closed
                    }
                    if self.state.compare_exchange(
                        old,
                        old + pin(slot),
                        AcqRel,
                        Acquire,
                    ).is_err() {
                        continue;
                    }
                }

                let expected = 100 + generation;
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");
                thread::yield_now();
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");

                if !missing_pin {
                    let prior = self.state.fetch_sub(pin(slot), Release);
                    assert!(pins(prior, slot) > 0, "reader pin underflow");
                }
                return true;
            }
            false
        }
    }

    #[test]
    fn acquire_release_packed_admission() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let writer_shared = shared.clone();
            let writer = thread::spawn(move || {
                let _ = writer_shared.publish(false, false);
            });
            let reader_shared = shared.clone();
            let reader = thread::spawn(move || {
                let _ = reader_shared.read(false);
            });
            writer.join().unwrap();
            reader.join().unwrap();
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0) + pins(end, 1), 0);
            assert!(end & GEN_MASK <= MAX_GENERATION);
        });
    }

    #[test]
    fn two_writers_are_serialized_and_both_commits_are_visible() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut writers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                writers.push(thread::spawn(move || {
                    // A contending writer may return busy; bounded retries belong to
                    // the caller/scheduler and are intentionally explicit here.
                    for _ in 0..4 {
                        if s.publish(false, false) { return true; }
                        thread::yield_now();
                    }
                    false
                }));
            }
            let mut successes = 0;
            for writer in writers {
                if writer.join().unwrap() { successes += 1; }
            }
            // A failed try-lock is ordinary backpressure. Once both racing calls
            // have returned, retry the one uncommitted transaction serially.
            if successes == 1 {
                assert!(shared.publish(false, false));
                successes += 1;
            }
            assert_eq!(successes, 2);
            assert_eq!(shared.generation(), 2);
            assert_eq!(shared.data[0].load(Relaxed), 102);
            assert_eq!(shared.data[1].load(Relaxed), 101);
        });
    }

    #[test]
    fn several_readers_share_one_slot_without_pin_overflow() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut readers = Vec::new();
            for _ in 0..3 {
                let s = shared.clone();
                readers.push(thread::spawn(move || { assert!(s.read(false)); }));
            }
            for r in readers { r.join().unwrap(); }
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0), 0);
            assert_eq!(pins(end, 1), 0);
        });
    }

    #[test]
    fn pin_counter_saturation_rejects_without_wrapping() {
        loom::model(|| {
            let shared = Shared::new();
            shared.state.store(MAX_PINS * pin(0), SeqCst);
            assert!(!shared.read(false));
            assert_eq!(pins(shared.state.load(SeqCst), 0), MAX_PINS);
        });
    }

    #[test]
    fn generation_saturation_fails_closed() {
        loom::model(|| {
            let shared = Shared::new();
            assert!(shared.publish(false, false));
            assert!(shared.publish(false, false));
            assert!(!shared.publish(false, false));
            assert_eq!(shared.generation(), MAX_GENERATION);
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_publish_before_payload() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || { let _ = s.publish(true, false); });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read(false); });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_missing_pin() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || {
                if s.publish(false, false) { let _ = s.publish(false, false); }
            });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read(true); });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_relaxed_generation_publication() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || { let _ = s.publish(false, true); });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read(false); });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }
}
