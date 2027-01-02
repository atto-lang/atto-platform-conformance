# Returning a closure through a second function

The [supplemental cases](../../contracts/call-site-ownership-escapes.json)
cross a second function boundary before the caller invokes a captured object.
For each of `rebind`, `mut` and `rebind mut`, a transfer returns 42, a loan
fails with E_OWNERSHIP and a read after transfer fails with E_MOVED.

All nine cases passed for [Java](java.json), [Graal](graal.json),
[.NET](net.json), [LLVM](llvm.json), [Cranelift](cranelift.json) and
[Rust nominal Wasm](rs.json). These runs use the same compiler inputs as
[the 200-case release trials](../ownership-v3/README.md), including the
local Graal integration. The nine cases are additional programs. No original
fixture or expected result was changed.

Run either ownership runner with `escapes` as the last argument. The inventory
tests independently compare the recorded blob IDs, diagnostics, artifact flags
and exit results to the declared expectations.
