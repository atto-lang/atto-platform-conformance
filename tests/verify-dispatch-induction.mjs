import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const path = fileURLToPath(new URL("./dispatch-select-induction-v1.smt2", import.meta.url));
const expected = [
    "base", "unsat",
    "inductive-preservation", "unsat",
    "one-commit-return-cleanup-retire", "unsat",
    "winner-immutability", "unsat",
    "cancelled-no-delivery", "unsat",
    "stale-resume-stutters", "unsat",
    "registrations-detached", "unsat",
    "counters-monotonic", "unsat",
    "mutation-double-commit", "sat",
    "mutation-undo-commit", "sat",
    "mutation-stale-resume", "sat",
    "mutation-double-cleanup", "sat",
];
const solver = process.env.Z3_BIN || "z3";
console.log(execFileSync(solver, ["--version"], {encoding:"utf8", timeout:10000}).trim());
const output = execFileSync(solver, ["-smt2", path], {encoding:"utf8", timeout:30000});
assert.deepEqual(output.trim().split(/\r?\n/).map(s => s.trim()), expected);
console.log(output);
console.log("DISPATCH_SELECT_INDUCTION: 8 UNSAT safety obligations; 4 SAT negative controls; ABSTRACT_ONLY");
