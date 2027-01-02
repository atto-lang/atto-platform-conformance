// Bounded-list acceptance only. Invoke the real Java/Graal ListAot class
// (command including classpath and class name) or the C++ list_frontend.
// This does not count as guest execution.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [backend, command, ...flags] = process.argv.slice(2);
if (!['java', 'graal', 'llvm'].includes(backend) || !command)
  throw Error('expected java|graal|llvm COMMAND [ARGS...]');

const cases = [];
function add(accept, init, tail = '42') {
  const source = 'pub fnc main(): int { val List<int> xs = [2, 3]; val r = '
    + init + '; return ' + tail + '; }\n';
  cases.push({ accept, source });
}

const filtered = 'list! for x in xs, when x > 3, -> x';
for (const cond of ['r eq []', '[] eq r', '[] eq []', 'r eq r', 'r eq [1]', '[1] eq r']) {
  for (const expr of [filtered, filtered + ' > 2']) {
    // The scalar return predicate admits comparisons of bound lists.
    add(cond === 'r eq r', expr, 'if ' + cond + ' then 42 else 1 fi');
  }
}

for (const [pass, inputs] of [
  [true, ['borrow! xs', '(borrow! xs)', '(xs)', 'xs', '(take! xs)', 'take! (xs)',
          'borrow! (xs)', '[3, 2]', '(std.comprehension(for y in xs, -> y))']],
  [false, ['take!xs', 'borrow!xs', 'take ! xs', '[1, 2,]', '[]']],
]) {
  for (const src of inputs) add(pass, filtered.replace(' in xs,', ' in ' + src + ','));
}

for (const head of ['list!for', 'list ! for']) add(false, filtered.replace('list! for', head));
for (const gap of [' //comment\n', '/*comment*/', '\n', '\t', ' '])
  add(true, filtered.replace('list! for', 'list!' + gap + 'for'));

for (const [pass, names] of [
  [true, 'std when list in take borrow int string bool step each push x _ whenx'],
  [false, 'fnc for if eq as let true from push! type match'],
]) {
  for (const name of names.split(' ')) add(pass, 'list! for ' + name + ' in xs, -> ' + name);
}

for (const [pass, projections] of [
  [true, ['1', '1 + x', 'x eq 2', '0 - x', 'x < 1', 'x neq 3', 'x -- 1', '-x',
          'x*-1', 'x - -1', 'x + -1', '1 + 2 * 3', 'x+1', 'x-1', 'x /*a*/ * x',
          'std.comprehension(for y in xs, -> y) eq []']],
  [false, ['x == 2', 'x != 3', 'x eq 1 eq true', 'x and true']],
]) {
  for (const projection of projections) add(pass, 'list! for x in xs, -> ' + projection);
}

add(true, 'list! for when in xs, when when > 2, -> when');
add(true, 'list! for std in std.comprehension(for x in xs, -> x), -> std');
add(true, 'list! /* comma , /* -> */ for */ for x in ((borrow! (xs))), -> x');
add(false, 'list! for std in xs, for y in std.comprehension(for n in xs, -> n), -> y');
add(false, 'list! for x in take!/* missing space */xs, -> x');
add(false, 'list! for x in (take! xs), for y in xs, -> y');
add(false, 'list! for x in xs, when false, for y in (take! xs), -> y');
add(false, 'list! for x in xs, -> x, when true');
add(false, 'list! for x in xs, -> x, -> x');
add(false, '[x for x in xs]');

for (const num of ['1_000', '1_0', '2_0_0', '0xff', '0Xf_F', '0o10', '0B1_0'])
  add(true, 'list! for x in xs, -> x + ' + num);
for (const num of ['1_', '1__2', '0x', '0o8', '0b2', '0x_FF', '0B101__1'])
  add(false, 'list! for x in xs, -> x + ' + num);
for (const condition of ['x !eq 1', 'x!eq 1', 'x neq 1'])
  add(true, 'list! for x in xs, when ' + condition + ', -> x');
add(false, 'list! for x in xs, when x !eq1, -> x');

const root = mkdtempSync(join(tmpdir(), 'list-admission-'));
let failures = 0;
try {
  for (const [index, { accept, source }] of cases.entries()) {
    const path = join(root, index + '.atto');
    const out = join(root, index + '.out');
    writeFileSync(path, source);
    const args = [...flags, path];
    if (backend !== 'llvm') args.push(out);
    const proc = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 });
    if (proc.error || proc.signal) throw proc.error ?? Error(proc.signal);
    const llvm = backend === 'llvm';
    const ir = llvm ? proc.stdout : existsSync(join(out, 'guest.ll'))
      ? readFileSync(join(out, 'guest.ll'), 'utf8') : '';
    const produced = llvm ? ir.length > 0 : existsSync(out);
    const ok = accept
      ? proc.status === 0 && ir.includes('define i32 @main()')
      : proc.status === 1 && !produced && /ATTO_STRICT_INVALID_EQUALITY_TOKEN|E_[A-Z_]+|(?:lexer|parse) error/i.test(proc.stderr)
        && !/StackOverflowError|OutOfMemoryError|AssertionError/.test(proc.stderr);
    if (!ok) {
      console.error({ index, accept, source, status: proc.status, diagnostic: proc.stderr.slice(0, 250) });
      ++failures;
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (failures) throw Error(failures + ' admission failures');
console.log(backend, cases.length, 'list admission checks passed');
