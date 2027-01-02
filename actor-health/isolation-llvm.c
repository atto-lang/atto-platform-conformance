/* Use the compiled actor and real scheduler. Only the entry point is wrapped. */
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
    OresSourceActorId a = oreslang_source_actor_spawn_id(left_init, receive, 1);
    OresSourceActorId b = oreslang_source_actor_spawn_id(right_init, receive, 1);
    CHECK(a && b && a != b);
    deliver(a, 2, 1, 2);
    deliver(b, 17, 1, 17);
    deliver(a, 3, 2, 5);
    CHECK(left_heap && right_heap && left_heap != right_heap);
    oreslang_source_actor_stop_id(a);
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
    puts("ISOLATION_COUNTER_OK retired=5 peer=43 replacement=7 stale_rejected=2");
    return 0;
}
