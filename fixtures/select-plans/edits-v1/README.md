# Select plan identity and turns

These ten experimental, single-owner guest programs use the rendezvous-v1
runner. From this directory, run the following commands.

```sh
python3 ../rendezvous-v1/check.py --suite edits-v1 --js /path/to/atto-source.js
python3 ../rendezvous-v1/check.py --suite edits-v1 --js /path/to/atto-source.js --llvm /path/to/atto-source.llvm
ATTO_JS=/path/to/atto-source.js python3 ../rendezvous-v1/check.py --suite edits-v1 --adapter /path/to/atto-source.java/tools/select-rendezvous-v1/run.sh
```

The expected numbers distinguish the following outcomes.

| Guest | Result | Reason |
| --- | ---: | --- |
| same-key-same-channel | 75 | Replacing the same source still invalidates an old handle. Payload 73 at version 2. |
| foreign-same-key | 20 | Another plan's handle does nothing. Payload 19 at version 1. |
| paused-handle | 33 | Pausing preserves identity. Removing twice changes the plan once. Payload 28 at version 5. |
| live-empty-and-pinned | 63 | The snapshot retains 10, and the live wait gets 50 at version 3. |
| read-turn | 29 | One read from each ready queue yields 3 and 26. |
| write-turn | 27 | Two writes pick keys 4 and 23 while both channels have capacity. |
| edited-turn | 41 | A reversing edit publishes version 3 and inherits the next turn. Payload 38. |
| pinned-turn | 81 | A late snapshot commit gets 23 without rotating the newer generation away from 58. |
| miss-does-not-rotate | 57 | A waiting read gets 27 from the second arm, then the first wins with 30. |
| rendezvous-sender-turn | 53 | Two offers on the same endpoint alternate payloads 17 and 36. |

The tests exercise committed results. They make no cross-actor scheduling
or independent frontend claim. Keep these separate from the compile-time
select-arms profile.
