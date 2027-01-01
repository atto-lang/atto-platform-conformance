#!/usr/bin/env node
// Check that one compiler refuses every program in fixtures/must-refuse-v1.
//
//   node bin/must-refuse-v1.mjs <backend> <compiler> [--observe]
//
// <compiler> is the executable, or for java and graal the class path, or for
// js the root of an atto-source.js checkout.
//
// Each group has a control program that follows the rule and near copies that
// break it in one place. A refusal only counts when the control is accepted;
// otherwise the compiler does not support that kind of program at all.
// fixtures/must-refuse-v1/expected/<backend>.json records what each compiler
// does. Any difference fails, in either direction. --observe prints what the
// compiler does in the same format, for review, and compares nothing.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compare, diagnostic } from "./must-refuse-judge.mjs";

const jvm = (cp, ...args) => ["java", "-cp", cp, "dev.oreslang.launcher.OresMain", ...args];
const jsModule = (root, module, entry, file) => ["node", "--input-type=module", "-e",
  "const [m,e,f]=process.argv.slice(1);const {readFileSync}=await import('node:fs');" +
  "const c=await import(m);try{c[e](readFileSync(f,'utf8'),e==='compileProgramV2'?{stdout:true}:undefined)}catch(x){console.error(x.message);process.exit(1)}",
  join(root, module), entry, file];
// Several check commands mean separate front ends; the first that accepts the
// control is used for its group.
const BACKENDS = {
  rs: { check: [(c, f) => [c, "--check", f]],
    durable: [(c, f, o) => [c, "--durable-counter-actor-v1", f, "-o", o]] },
  js: { check: [(c, f) => ["node", join(c, "bin/oreslang-jsc.mjs"), "--check", f],
      (c, f) => jsModule(c, "src/transpile-worker.mjs", "transpile_to_worker", f),
      (c, f) => jsModule(c, "src/program-v2.mjs", "compileProgramV2", f)],
    durable: [(c, f) => jsModule(c, "src/transpile-worker.mjs", "compile_durable_counter_actor_v1", f)] },
  llvm: { check: [(c, f) => [c, "--check", f]],
    durable: [(c, f) => [c, "--durable-counter-actor-v1", f]] },
  // The LLVM repository's second compiler, for programs with ordinary actors.
  "llvm-nominal": { check: [(c, f) => [c, "--check-nominal-source-v1", f]], durable: [] },
  cranelift: { check: [(c, f) => [c, "check", f], (c, f) => [c, "check-nominal-source-v1", f]],
    durable: [(c, f) => [c, "emit-durable-counter-object", f]] },
  net: { check: [(c, f) => [c, "check", f]],
    durable: [(c, f, o) => [c, "emit-durable-counter-v1", f, "--out", o + ".g.cs"]] },
  java: { check: [(c, f) => jvm(c, "--check", f)],
    durable: [(c, f, o) => jvm(c, "--durable-counter-actor-v1", f, "-o", join(dirname(o), "AttoDurableCounterV1.java"))] },
  forge: { check: [(c, f, o) => [c, f, "-o", o + ".cpp"]],
    durable: [(c, f, o) => [c, "--durable-counter-actor-v1", f, "-o", o + ".cpp"]] },
};
BACKENDS.graal = BACKENDS.java;

const [backend, compilerArg, flag] = process.argv.slice(2);
if (!Object.hasOwn(BACKENDS, backend) || !compilerArg || (flag && flag !== "--observe") || process.argv.length > 5) {
  console.error(`usage: must-refuse-v1.mjs <${Object.keys(BACKENDS).join("|")}> <compiler> [--observe]`);
  process.exit(2);
}
const isJvm = backend === "java" || backend === "graal";
const compiler = isJvm ? compilerArg : resolve(compilerArg);
const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/must-refuse-v1");
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const work = mkdtempSync(join(tmpdir(), "atto-must-refuse-"));

function check(command, file) {
  const out = mkdtempSync(join(work, "out-"));
  const [cmd, ...args] = command(compiler, file, join(out, "artifact"));
  const run = spawnSync(cmd, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 1 << 26 });
  // A crash or a missing compiler is never a refusal.
  if (run.error || run.signal || run.status === null || run.status > 2)
    throw new Error(`${cmd} ${args.join(" ")}: ${run.error?.message ?? run.signal ?? `exit ${run.status}`}\n${run.stderr}`);
  return run.status === 0 ? null : diagnostic(run.stderr + "\n" + run.stdout, file);
}

const observed = {};
try {
  for (const group of manifest.groups) {
    const at = name => join(dir, group.id, name);
    const refusals = [];
    const command = BACKENDS[backend][group.mode].find(c => {
      const why = check(c, at("control.atto"));
      if (why !== null) refusals.push(why);
      return why === null;
    });
    observed[group.id] = command
      ? Object.fromEntries(group.refuse.map(r => [r.source, check(command, at(r.source)) ?? "ACCEPTED"]))
      : { unsupported: refusals.join(" | ") || "no command for this kind of program" };
  }
} finally { rmSync(work, { recursive: true, force: true }); }

if (flag) {
  console.log(JSON.stringify({ backend, observed }, null, 2));
} else {
  const expected = JSON.parse(readFileSync(join(dir, "expected", `${backend}.json`), "utf8"));
  const { rows, failed } = compare(manifest, expected, observed);
  for (const row of rows) console.log(JSON.stringify({ backend, ...row }));
  console.log(JSON.stringify({ backend, total: rows.length, failed,
    refused: rows.filter(r => r.result === "REFUSED").length,
    refused_for_another_reason: rows.filter(r => r.result === "OTHER_REASON").length,
    known_gaps: rows.filter(r => r.result === "KNOWN_GAP").length,
    unsupported: rows.filter(r => r.result === "UNSUPPORTED").length }));
  process.exit(failed ? 1 : 0);
}
