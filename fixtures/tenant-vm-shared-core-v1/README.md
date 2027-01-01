# Actors inside a TenantVM, v1

The same programs, run as tenants by every host language, must give the same answers.
Each tenant has its own memory. All of them share one OS process, and nothing here
starts a child process.

| Table | What it holds | Guests |
| --- | --- | --- |
| `scalar-cases.tsv` | actors whose messages are one integer | `guests/scalar/*.atto` |
| `typed-cases.tsv` | actors with classes, enums, arrays and options in messages | `guests/typed/*.atto` |
| `typed-frames.tsv` | the bytes of such messages, from an independent encoder | none |
| `attack-cases.tsv` | attacks that a host and the neighbour tenant must survive | `guests/attack/hostile.wat` |

The files are copies from `atto-source.llvm`, and `manifest.json` says from which commit,
with the SHA-256 of each. Comments in the tables name the folders of that repository. To
change a case, change it there first, run every host, and then copy it here.

## How a runner reads the tables

1. Columns are separated by one tab, and a line that begins with `#` is a comment. Fail
   on a value or a guest you do not know. Never skip a case.
2. `messages` go one after the other to one actor. `answers` has one entry for each.
3. In `scalar-cases.tsv` an integer is 8 bytes, little-endian. In `typed-cases.tsv` a
   message is JSON by its type, and `init:` comes before the arguments of the actor.
   `hex:` is all bytes of a message or reply, `bytes:N` is N zero bytes, and `empty` is none.
4. `end` is why the tenant ended after a shutdown. `None` means nothing was wrong.
5. Run all cases again at the same time, each in many tenants. The answers stay the same.
6. For `attack-cases.tsv`, a tenant called `neighbour` works all the time. After each
   attack its state must be exactly right. `@peer` is an actor of that neighbour.
7. A runner must fail if one expected answer is changed.

The wire form of typed messages is a
[proposal](https://github.com/atto-lang/atto-spec/blob/main/proposals/tenant-actor-messages-v1.md).
That a message may hold an `ActorRef` of the same tenant is a
[decision](https://github.com/atto-lang/atto-spec/blob/main/decisions/2027-01-01-actor-refs-in-tenant-messages.md).

## What this does not show

- **It does not allow any backend to run untrusted code.** Nothing here tests Spectre
  attacks, and there was no outside security review.
- All hosts load the same runtime, `libtenantvm`. So this compares the hosts and not
  independent implementations of isolation.
- Files, web servers, hot upgrades and AttoAssembly guests have tests in the source
  repositories only.

Results are in
[`contracts/tenant-vm-shared-core-v1-evidence.json`](../../contracts/tenant-vm-shared-core-v1-evidence.json).
