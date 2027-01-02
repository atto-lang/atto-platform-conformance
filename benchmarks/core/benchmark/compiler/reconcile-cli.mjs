import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cases } from './scalar-pilot.mjs';
import { generate_corpus } from './scalar-corpus.mjs';
import { reconcile } from './reconcile.mjs';

// Derive expected source digests from the checked-in corpus, not a report.
const args = process.argv.slice(2);
if (![4,6].includes(args.length) || !['fixed','generated'].includes(args[0]) ||
    (args[0] === 'fixed' && args.length !== 4) || (args[0] === 'generated' && args.length !== 6))
  throw Error('usage: node reconcile-cli.mjs fixed JAVA_JSON RUST_JSON LLVM_JSON | generated COUNT SEED JAVA_JSON RUST_JSON LLVM_JSON');
const workload = args[0];
const seed = workload === 'fixed' ? null : Number(args[2]);
const fixtures = workload === 'fixed' ? cases : generate_corpus(Number(args[1]), seed, {exit_safe:true})
  .map(f=>({id:f.path.slice(0,-5),source:f.source,expected:f.expected}));
const manifest = {workload,seed,cases:fixtures.map(c=>({id:c.id,expected:c.expected,
  source_digest:createHash('sha256').update(c.source).digest('hex')}))};
const reports = args.slice(-3).map(path=>{
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16*1024*1024) throw Error('invalid report file');
  const bytes = readFileSync(path);
  if (bytes.length > 16*1024*1024) throw Error('oversized report');
  return JSON.parse(bytes.toString('utf8'));
});
console.log(JSON.stringify(reconcile(manifest,reports),null,2));
