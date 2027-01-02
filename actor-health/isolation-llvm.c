/* Use the compiled actor and real scheduler. Observe allocation and release at link time. */
#define _POSIX_C_SOURCE 200809L
#include "oreslang/runtime/SourceActorBootstrap.h"
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "isolation check %d failed: %s\n", __LINE__, #x); abort(); } } while (0)

extern void oreslang_actor_IsolationCounter_init(OresActorI64Heap *, uint64_t, uint64_t);
extern int64_t oreslang_actor_IsolationCounter_on_message(
    OresActorI64Heap *, uint64_t, uint64_t, int64_t);

// Record the allocation size used by the real heap constructor. The test
// spawns A first. Only its constructor can arm the allocation observer.
static _Thread_local int measuring;
static _Thread_local void *allocation;
static _Thread_local size_t allocation_bytes;
static _Atomic uintptr_t observed;
static _Atomic unsigned opened, scrubbed, pinned, blocked;
static size_t observed_bytes;
static OresActorLoan read_loan;

extern void *__real_calloc(size_t, size_t);
extern void __real_free(void *);
extern OresActorI64Heap *__real_ores_actor_i64_heap_open(uint64_t, uint64_t, uint64_t);

void *__wrap_calloc(size_t n, size_t size) {
    void *ptr = __real_calloc(n, size);
    if (measuring) {
        CHECK(ptr && n && size && n <= SIZE_MAX / size && !allocation);
        allocation = ptr;
        allocation_bytes = n * size;
    }
    return ptr;
}

OresActorI64Heap *__wrap_ores_actor_i64_heap_open(uint64_t actor, uint64_t incarnation, uint64_t slots) {
    if (atomic_fetch_add(&opened, 1) != 0)
        return __real_ores_actor_i64_heap_open(actor, incarnation, slots);
    measuring = 1;
    OresActorI64Heap *heap = __real_ores_actor_i64_heap_open(actor, incarnation, slots);
    measuring = 0;
    CHECK(heap == allocation && allocation_bytes >= sizeof(int64_t));
    observed_bytes = allocation_bytes;
    allocation = NULL;
    atomic_store(&observed, (uintptr_t)heap);
    return heap;
}

void __wrap_free(void *ptr) {
    uintptr_t expected = (uintptr_t)ptr;
    if (ptr && atomic_compare_exchange_strong(&observed, &expected, 0)) {
        CHECK(!atomic_load(&pinned) && atomic_load(&blocked) == 1);
        const volatile unsigned char *bytes = ptr;
        for (size_t i = 0; i < observed_bytes; ++i) CHECK(bytes[i] == 0);
        __real_free(ptr);
        atomic_fetch_add(&scrubbed, 1);
        return;
    }
    __real_free(ptr);
}

// Borrow field 0 after the first compiled turn, keeping its loan across B's
// turn. Probe A on its own admitted carrier so a wrong carrier cannot explain
// the denial. The same compiled handler then updates it after release.
static int64_t left_receive(OresActorI64Heap *heap, uint64_t domain, uint64_t epoch, int64_t value) {
    CHECK((uintptr_t)heap == atomic_load(&observed));
    if (value == 2) {
        int64_t result = oreslang_actor_IsolationCounter_on_message(heap, domain, epoch, value);
        read_loan = ores_actor_i64_heap_borrow(heap, (OresActorTurn){domain, epoch},
                                              (OresActorSlot){domain, 0, 1});
        CHECK(read_loan.nonce && !atomic_exchange(&pinned, 1));
        return result;
    }
    CHECK(value == 3 && atomic_load(&pinned));
    int64_t before = 0, after = 0;
    CHECK(ores_actor_i64_heap_field_try_read(heap, domain, epoch, 0, &before) && before == 2);
    CHECK(!ores_actor_i64_heap_field_try_write(heap, domain, epoch, 0, 999));
    CHECK(ores_actor_i64_heap_field_try_read(heap, domain, epoch, 0, &after) && after == before);
    atomic_fetch_add(&blocked, 1);
    ores_actor_i64_heap_release(heap, read_loan);
    atomic_store(&pinned, 0);
    return oreslang_actor_IsolationCounter_on_message(heap, domain, epoch, value);
}

static _Atomic uintptr_t left_heap, right_heap;
static void left_init(OresActorI64Heap *heap, uint64_t domain, uint64_t epoch) {
    atomic_store(&left_heap, (uintptr_t)heap);
    oreslang_actor_IsolationCounter_init(heap, domain, epoch);
}
static void right_init(OresActorI64Heap *heap, uint64_t domain, uint64_t epoch) {
    atomic_store(&right_heap, (uintptr_t)heap);
    oreslang_actor_IsolationCounter_init(heap, domain, epoch);
}

static void deliver(OresSourceActorId actor, int64_t n, uint64_t count, int64_t sum) {
    CHECK(oreslang_source_actor_try_send_id(actor, n));
    OresSourceActorMessageReceipt r = {0};
    for (int i = 0; i < 5000; ++i) {
        CHECK(oreslang_source_actor_message_receipt_id(actor, &r));
        CHECK(!r.stop_requested && !r.failed_messages && !r.failure_code);
        if (r.processed_callbacks >= count) break;
        const struct timespec interval = {0, 1000000};
        nanosleep(&interval, NULL);
    }
    CHECK(r.processed_callbacks == count && r.successful_messages == count);
    CHECK(r.last_success_result == sum);
}

int __wrap_main(void) {
    OresSourceActorMessage receive = oreslang_actor_IsolationCounter_on_message;
    OresSourceActorId a = oreslang_source_actor_spawn_id(left_init, left_receive, 1);
    OresSourceActorId b = oreslang_source_actor_spawn_id(right_init, receive, 1);
    CHECK(a && b && a != b);
    deliver(a, 2, 1, 2);
    CHECK(atomic_load(&pinned));
    deliver(b, 17, 1, 17);
    CHECK(atomic_load(&pinned) && !atomic_load(&scrubbed));
    deliver(a, 3, 2, 5);
    CHECK(left_heap && right_heap && left_heap != right_heap);
    CHECK(!atomic_load(&scrubbed));
    oreslang_source_actor_stop_id(a);
    CHECK(atomic_load(&scrubbed) == 1 && !atomic_load(&observed));
    CHECK(oreslang_source_actor_send_status_id(a, 500) == ORES_NATIVE_SEND_INVALID_REF);
    deliver(b, 25, 2, 42);
    OresSourceActorId c = oreslang_source_actor_spawn_id(
        oreslang_actor_IsolationCounter_init, receive, 1);
    CHECK(c && c != a && c != b);
    CHECK(oreslang_source_actor_send_status_id(a, 900) == ORES_NATIVE_SEND_INVALID_REF);
    deliver(c, 7, 1, 7);
    deliver(b, 1, 3, 43);
    oreslang_source_actor_stop_id(c);
    oreslang_source_actor_stop_id(b);
    CHECK(oreslang_source_actor_test_terminal_notices() == 3);
    CHECK(oreslang_source_actor_test_stopped_notices() == 3);
    CHECK(!oreslang_source_actor_test_panic_notices());
    CHECK(atomic_load(&opened) == 3 && atomic_load(&scrubbed) == 1);
    puts("ISOLATION_COUNTER_OK retired=5 peer=43 replacement=7 stale_rejected=2 blocked=1 scrubbed=1");
    return 0;
}
