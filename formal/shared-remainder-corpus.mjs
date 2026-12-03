// Reproduce the byte-identical Java/Forge differential corpus, not compiler execution.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const lo = -(1n << 63n), hi = (1n << 63n) - 1n;
const points = [lo, lo + 1n, -2n, -1n, 0n, 1n, 2n, hi - 1n, hi];
const files = new Map(), rows = [];
function add(expr, a, b, outcome) {
  const id = 'case-' + String(rows.length).padStart(3, '0');
  files.set(id + '.atto', 'fnc checked(int x, int y): int { return ' + expr + '; }\npub fnc main(): int { return checked(' + a + ', ' + b + '); }\n');
  rows.push(id + '\t' + outcome);
}
for (const a of points) for (const b of points) {
  const r = b === 0n ? null : a % b;
  const m = r === null ? null : r < 0n ? r + (b < 0n ? -b : b) : r;
  add('Integer.rem(x, y)', a, b, r === null ? 'ZERO' : 'VALUE:' + r);
  add('Integer.mod(x, y)', a, b, m === null ? 'ZERO' : 'VALUE:' + m);
}
add('Integer.rem(x + 1, y)', hi, 0n, 'OVERFLOW');
add('Integer.rem(x, y) + 1', hi, 0n, 'ZERO');
add('Integer.mod(x + 1, y)', hi, 0n, 'OVERFLOW');
add('Integer.mod(x, y) + 1', hi, 0n, 'ZERO');
add('Integer.rem(Integer.mod(x, y), y)', -7n, 3n, 'VALUE:2');
add('(Integer.mod(x, y) eq 2) ? 17 : 2', -7n, 3n, 'VALUE:17');
const values = rows.filter(r => r.includes('\tVALUE:')).length;
const zeros = rows.filter(r => r.endsWith('\tZERO')).length;
const overflows = rows.filter(r => r.endsWith('\tOVERFLOW')).length;
if (rows.length !== 168 || values !== 146 || zeros !== 20 || overflows !== 2) throw Error('unexpected corpus coverage');
files.set('expected.tsv', rows.join('\n') + '\n');
const manifest = [...files].map(([name, bytes]) => sha256(bytes) + '  ' + name + '\n').join('');
const corpusHash = sha256(manifest), receiptHash = sha256(files.get('expected.tsv'));
if (corpusHash !== '960db893723d79d91d1814a43d77714c4285def1da0cf8271c02d233ec5b2d4b' ||
    receiptHash !== 'e0005d15b6533df2353445992528dbbb77267b7b1625c3b5c762e7ef7c513ae1') throw Error('qualified corpus identity mismatch');
if (process.argv.length !== 3) throw Error('usage: node shared-remainder-corpus.mjs NEW_OUTPUT_DIRECTORY');
const output = process.argv[2];
mkdirSync(output);
for (const [name, bytes] of files) writeFileSync(join(output, name), bytes, { flag: 'wx' });
writeFileSync(join(output, 'SHA256SUMS'), manifest, { flag: 'wx' });
console.log('SHARED_REMAINDER_CORPUS_PASS cases=168 values=146 zero=20 overflow=2 manifest=' + corpusHash + ' expected=' + receiptHash + ' compiler_execution=false');
