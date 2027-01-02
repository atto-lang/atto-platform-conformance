# Proposed AOT measurement protocol

Run trusted direct SHARED and ISOLATED first with zero tenant creation. Repeat eligible workloads inside one qualified tenant. Then hold actor count fixed and vary tenants across 1, 10 and 100. Record unsupported combinations separately. Never admit untrusted direct work for a benchmark.

1. Pin compiler and runtime revisions, target, host, limits and guest threading. Warm up once and run five fresh processes per configuration.
2. Measure empty host, then empty tenant domains. Spawn actors in powers of ten up to one million under a declared host budget. Touch a distinct state sentinel per actor and verify every reply. Record committed and resident bytes separately from reserved address space.
3. Compute incremental resident bytes per actor from the matched empty baseline. Measure tenant startup separately. Record p50/p99 spawn-to-first-reply, steady message throughput and retirement latency.
4. Run ten million create/retire operations in bounded batches if capacity permits. Drain pins and I/O. Compare live allocation ledgers against baseline and record retained allocator caches separately.
5. Revoke one tenant under load and verify continued progress for direct actors and other tenants. Reject measurements with incorrect replies, lost isolation or stale authority. Report resource stops and failures, including the last successful size.

These are capacity experiments. Keep the separate 108 GiB aggregate memory experiment distinct from actor count. No timing results yet.
