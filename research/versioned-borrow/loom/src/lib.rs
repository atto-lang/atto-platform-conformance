//! Bounded Loom model for packed versioned-borrow pins, publication and writer admission.
//! Research model only: not the production runtime, a full C++/JMM proof, or a liveness proof.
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
        // Low nibble: generation. Following nibbles: pin counts for each slot.
        state: AtomicUsize,
        data: [AtomicUsize; 2],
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

        fn check_active_payload(&self) {
            let state = self.state.load(SeqCst);
            let generation = state & GEN_MASK;
            assert_eq!(
                self.data[generation % 2].load(Relaxed),
                100 + generation,
                "snapshot identity"
            );
        }

        fn publish(&self, early: bool, relaxed: bool) -> bool {
            self.publish_mode(early, relaxed, true)
        }

        fn publish_mode(&self, early: bool, relaxed: bool, use_writer_gate: bool) -> bool {
            if use_writer_gate
                && self.writer.compare_exchange(false, true, Acquire, Relaxed).is_err()
            {
                return false; // bounded try-lock; caller/scheduler decides whether to retry
            }

            // Stage once from the active payload. With writer admission held, this
            // remains the correct base across reader-pin CAS retries. Without it,
            // two writers can stage from the same generation and lose one update.
            let initial = self.state.load(Acquire);
            let initial_generation = initial & GEN_MASK;
            if initial_generation >= MAX_GENERATION {
                if use_writer_gate { self.writer.store(false, Release); }
                return false;
            }
            let candidate = self.data[initial_generation % 2].load(Relaxed) + 1;
            thread::yield_now();

            let result = self.publish_staged(candidate, early, relaxed);
            if use_writer_gate {
                self.writer.store(false, Release);
            }
            result
        }

        fn publish_staged(&self, candidate: usize, early: bool, relaxed: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(Acquire);
                let generation = old & GEN_MASK;
                if generation >= MAX_GENERATION {
                    return false; // generation exhaustion fails closed
                }
                let next = generation + 1;
                let slot = next % 2;
                if pins(old, slot) != 0 {
                    return false;
                }

                // Payload must be complete before the generation is published.
                if !early {
                    self.data[slot].store(candidate, Relaxed);
                }
                thread::yield_now();

                let new = (old & !GEN_MASK) | next;
                let success = if relaxed {
                    self.state.compare_exchange(old, new, Relaxed, Relaxed).is_ok()
                } else {
                    self.state.compare_exchange(old, new, AcqRel, Acquire).is_ok()
                };
                if success {
                    if early {
                        thread::yield_now();
                        self.data[slot].store(candidate, Relaxed);
                    }
                    return true;
                }
                // If a reader changed the same packed atomic, retry. The staged
                // candidate is safe to reuse only while the writer gate is held.
            }
            false
        }

        fn read(&self, missing_pin: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(Acquire);
                let generation = old & GEN_MASK;
                let slot = generation % 2;

                if !missing_pin {
                    if pins(old, slot) == MAX_PINS {
                        return false; // do not wrap the packed pin nibble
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
    fn reader_registration_and_publication_use_one_packed_atomic() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || { let _ = s.publish(false, false); });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read(false); });
            writer.join().unwrap();
            reader.join().unwrap();
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0) + pins(end, 1), 0);
            assert!(end & GEN_MASK <= MAX_GENERATION);
            shared.check_active_payload();
        });
    }

    #[test]
    fn two_writers_serialize_staged_payload_updates() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut writers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                writers.push(thread::spawn(move || s.publish(false, false)));
            }
            let mut successes = 0;
            for writer in writers {
                if writer.join().unwrap() { successes += 1; }
            }
            // A concurrent try-lock miss is normal. Retry the uncommitted update
            // after the racing writer has completed.
            if successes == 1 {
                assert!(shared.publish(false, false));
                successes += 1;
            }
            assert_eq!(successes, 2);
            assert_eq!(shared.generation(), 2);
            shared.check_active_payload();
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
            for reader in readers { reader.join().unwrap(); }
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0), 0);
            assert_eq!(pins(end, 1), 0);
        });
    }

    #[test]
    fn pin_counter_saturation_fails_closed() {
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
            shared.check_active_payload();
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
    fn mutant_missing_reader_pin() {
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

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_missing_writer_gate_loses_staged_update() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut writers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                writers.push(thread::spawn(move || {
                    let _ = s.publish_mode(false, false, false);
                }));
            }
            for writer in writers { writer.join().unwrap(); }
            shared.check_active_payload();
        });
    }
}
