"""Run the same trusted Atto programs on independently built compilers."""
import argparse
import base64
from itertools import permutations, product
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
REGISTRY = HERE.parents[1] / 'conformance/single-line-named-calls-v1.json'


def cases():
    registry = json.loads(REGISTRY.read_text())['cases']
    yield from registry
    base = registry[0]['source'].split('return connect ')[0]
    for name, args, control in [
        ('mixed-literal', ' "api.com" port: 443', '"api.com", port: 443'),
        ('mixed-pun', ' "api.com" :port', '"api.com", :port'),
        ('mixed-equals', ' "api.com" port=443', '"api.com", port=443'),
        ('indented', '\n    host: "api.com"\n    port: 443', 'host: "api.com", port: 443'),
        ('indented-pun', '\n    :port\n    :host', ':port, :host'),
        ('indented-mixed', '\n    :host\n    port=443', ':host, port=443'),
    ]:
        yield dict(id=name, source=base+'return connect'+args+'\n}',
                   control=base+'return connect('+control+');\n}',
                   expected=dict(kind='return-i64', decimal='443'))
    prefix = ('fnc digits(int a, int b, int c): int { return a * 100 + b * 10 + c; } '
              'pub fnc main(): int { val a = 1; val b = 2; val c = 3; return digits')
    for order in permutations('abc'):
        for styles in product('cep', repeat=3):
            args = []
            for name, style in zip(order, styles):
                value = '123'['abc'.index(name)]
                args.append({'c': name + ': ' + value, 'e': name + '=' + value, 'p': ':' + name}[style])
            yield dict(id='digits-' + ''.join(order + styles),
                       source=prefix + ' ' + ' '.join(args) + '\n}',
                       control=prefix + '(' + ', '.join(args) + ');\n}',
                       expected=dict(kind='return-i64', decimal='123'))


def method_cases():
    """Extra qualification for compilers with nominal call support."""
    for name, prefix, call, control in [
        ('method', 'define class Counter as pub add(int n): int { return n+1; } end '
         'pub fnc main(): int { val c=new Counter(); return c.add',
         ' n: 41', '(n: 41)'),
        ('grouped', 'fnc f(int a,int b):int{return a*10+b;} pub fnc main():int{return (f',
         ' b=1 a: 4) + 1', '(b=1,a:4)) + 1'),
        ('bool', 'fnc f(bool ok, int n):int{ if (ok) {return n;} return 0;} '
         'pub fnc main():int{val bool ok=true;return f',
         ' :ok n=42', '(:ok,n=42)'),
    ]:
        yield dict(id=name, source=prefix + call + ';}', control=prefix + control + ';}',
                   expected=dict(kind='return-i64', decimal='42'))


def binding_cases():
    prefix = ('fnc identity<T>(T value): T { return value; } '
              'pub fnc main(): int { val value = 42; return identity')
    for name, arg in [('colon', 'value: 42'), ('pun', ':value'), ('equals', 'value=42')]:
        yield dict(id='generic-' + name, source=prefix + ' ' + arg + '\n}',
                   control=prefix + '(' + arg + ');}', expected=dict(kind='return-i64', decimal='42'))
    for name, params, call, control in [
        ('trailing', 'int a, int b? = 2', 'a: 4', 'a:4'),
        ('leading', 'int a? = 4, int b', 'b=2', 'b=2'),
        ('supplied', 'int a, int b? = 0', 'b=2 a:4', 'b=2,a:4'),
        ('missing-required', 'int a, int b? = 2', 'b=2', None),
        ('unknown-label', 'int a, int b? = 2', 'c=4', None),
    ]:
        prefix = 'fnc combine(' + params + '): int {return a*10+b;} pub fnc main():int{return combine'
        source = prefix + ' ' + call + '\n}'
        if control is None:
            yield dict(id='default-' + name, source=source,
                       expected=dict(kind='semantic-or-syntax-rejection', artifact=False))
        else:
            yield dict(id='default-' + name, source=source, control=prefix + '(' + control + ');}',
                       expected=dict(kind='return-i64', decimal='42'))


def constructor_cases():
    prefix = ('define class Counter as final int offset; constructor(int start){self.offset=start;} '
              'pub read():int{return self.offset;} end pub fnc main():int{val start=42; val c=')
    suffix = 'return c.read();}'
    for name, call, actual in [
        ('pun', 'new Counter :start', 'start'),
        ('prefix', 'new Counter start: 42', '42'),
        ('virtual', 'Counter::new start=42', '42'),
        ('indented', 'new Counter\n    start=42', '42'),
        ('field-name', 'new Counter offset=42', None),
        ('duplicate', 'new Counter start=42 start: 1', None),
    ]:
        source = prefix + call + '\n' + suffix
        if actual is None:
            yield dict(id=name, source=source,
                       expected=dict(kind='semantic-or-syntax-rejection', artifact=False))
        else:
            yield dict(id=name, source=source, control=prefix + 'new Counter(' + actual + ');' + suffix,
                       expected=dict(kind='return-i64', decimal='42'))


def run(command, **kwargs):
    return subprocess.run(command, timeout=180, check=True, **kwargs)


def native(options, work, suite):
    llvm = options.backend == 'llvm'
    runtime = options.runtime.resolve()
    entry = work / 'entry.c'
    entry.write_text("""#include <stdint.h>
#include <stdio.h>
extern int32_t oreslang_nominal_entry_v1(int64_t*);
int main(void) {
    int64_t result = 0;
    int rc = oreslang_nominal_entry_v1(&result);
    printf("%lld", (long long)result);
    return rc;
}
""")
    run([options.cc, '-c', '-I', runtime.parent.parent, entry,
         *[runtime / f'Native{name}Region.c' for name in ['Record', 'IntArray', 'String']]], cwd=work)
    objects = list(work.glob('*.o'))
    source = work / 'guest.atto'
    artifact = source.with_suffix('.ll' if llvm else '.o')
    command = ([options.compiler, '--emit-nominal-llvm-v1', source, '-o', artifact] if llvm
               else [options.compiler, 'emit-hosted-nominal-object-v1', source])
    for case in suite:
        expected = case['expected'].get('decimal')
        original = None
        for key in ('source', 'control'):
            if key not in case:
                continue
            source.write_text(case[key])
            artifact.unlink(missing_ok=True)
            result = subprocess.run(command, capture_output=True, timeout=60)
            if expected is None:
                if (result.returncode <= 0 or not result.stderr or result.stdout or artifact.exists()
                        or b'panicked' in result.stderr):
                    raise RuntimeError(case['id'], result.stderr)
                continue
            if result.returncode:
                raise RuntimeError(case['id'], key, result.stderr)
            if not llvm:
                artifact.write_bytes(result.stdout)
            data = artifact.read_bytes()
            if original is not None and data != original:
                raise RuntimeError(case['id'], 'artifact mismatch')
            original = data
            # Identical control bytes execute the same entry. Link each pair once.
            if key == 'source':
                run([options.cc, '-Wno-override-module', artifact, *objects, '-o', work / 'guest'])
                actual = run([work / 'guest'], stdout=subprocess.PIPE).stdout.decode()
                if actual != expected:
                    raise RuntimeError(case['id'], expected, actual)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backend', choices=['java', 'graal', 'llvm', 'cranelift', 'js', 'rs'])
    parser.add_argument('--compiler', type=Path, help='compiler executable or JS repository root')
    parser.add_argument('--runtime', type=Path, help='LLVM src/main/cpp/oreslang/runtime')
    parser.add_argument('--cc', default='clang')
    parser.add_argument('--classpath', help='compiler classes and dependencies')
    parser.add_argument('--jdk', type=Path, default=os.getenv('JAVA_HOME'))
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--bindings', action='store_true', help='run generics and literal defaults')
    group.add_argument('--constructors', action='store_true', help='run the explicit constructor cases')
    group.add_argument('--methods', action='store_true', help='run the three extra nominal profile cases')
    options = parser.parse_args()
    suite = list(binding_cases() if options.bindings else constructor_cases() if options.constructors else method_cases() if options.methods else cases())
    with TemporaryDirectory() as tmp:
        work = Path(tmp).resolve()
        if options.backend in ('java', 'graal'):
            if not options.jdk or not options.classpath:
                parser.error('supply JAVA_HOME or --jdk and --classpath')
            run([options.jdk / 'bin/javac', '-proc:none', '-cp', options.classpath,
                 '-d', work, HERE / 'NamedLineRun.java'])
            lines = []
            for case in suite:
                for key in ('source', 'control'):
                    if key in case:
                        value = case['expected'].get('decimal', 'reject')
                        encoded = base64.b64encode(case[key].encode()).decode()
                        lines.append(f"{case['id']}-{key} {value} {encoded}\n")
            run([options.jdk / 'bin/java', '--enable-native-access=ALL-UNNAMED',
                 '-cp', str(work) + os.pathsep + options.classpath, 'dev.oreslang.NamedLineRun'],
                input=''.join(lines).encode())
        elif options.backend in ('js', 'rs'):
            run(['node', HERE / 'guest.mjs', options.backend, options.compiler.resolve(), work],
                input=json.dumps(suite).encode())
        else:
            native(options, work, suite)
    print(options.backend, 'passed', len(suite), 'cases including',
          sum('control' in c for c in suite), 'paired controls')


if __name__ == '__main__':
    main()
