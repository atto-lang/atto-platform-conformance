#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const EXCLUDED_PREFIXES = [
  ".git/",
  "node_modules/",
  // These need compiler inputs (ATTO_V3_FIXTURE and similar) from their own workflows.
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/cranelift/native-session.test.mjs",
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/forge/",
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/hdl/",
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/js/",
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/llvm-native/",
  "harness/compiler-parity/fixtures/package-namespace-v3/adapters/native/",
  // These include tests that build and run Linux ELF64 programs.
  ...(process.platform === "linux" ? [] : ["harness/compiler-parity/", "benchmarks/core/"]),
];

function collectTests(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    const rel = relative(ROOT, abs).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      if (EXCLUDED_PREFIXES.some((p) => (rel + "/").startsWith(p))) continue;
      collectTests(abs, out);
    } else if (entry.isFile()) {
      if (EXCLUDED_PREFIXES.includes(rel)) continue;
      if (
        // Same file names as `node --test` discovers by default.
        /[._-]test\.[cm]?js$/.test(entry.name) ||
        /^test(-.*)?\.[cm]?js$/.test(entry.name) ||
        ((rel.startsWith("test/") || rel.includes("/test/")) && /\.[cm]?js$/.test(entry.name))
      ) {
        out.push(rel);
      }
    }
  }
  return out;
}

const files = collectTests(ROOT).sort();
if (files.length === 0) {
  console.error("No source-free unit test files found.");
  process.exit(1);
}
const res = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(res.status ?? 1);
