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


def four_slot_cases():
    """Every order, with all 27 spelling choices on any three of the four slots."""
    prefix = ('fnc digits(int a, int b, int c, int d): int { return a*1000+b*100+c*10+d; } '
              'pub fnc main(): int { val a=1; val b=2; val c=3; val d=4; val extra=5; return digits ')
    def argument(name, style):
        value = str('abcd'.index(name) + 1) if name != 'extra' else '5'
        return (name + ': ' + value, name + '=' + value, ':' + name)[style]

    for order in permutations('abcd'):
        for triple in product(range(3), repeat=3):
            # Modular addition is invertible for each input given the other two.
            styles = triple + (sum(triple) % 3,)
            args = [argument(k, style) for k, style in zip(order, styles)]
            yield dict(id='four-' + ''.join(order) + '-' + ''.join('cep'[i] for i in styles),
                       source=prefix + ' '.join(args) + '\n}',
                       control=prefix.rstrip() + '(' + ', '.join(args) + ');}',
                       expected=dict(kind='return-i64', decimal='1234'))
        for style in range(3):
            first = [argument(k, style) for k in order[:3]]
            for fault, last in [('missing', []), ('unknown', [argument('extra', style)]),
                                ('duplicate', [argument(order[0], (style + 1) % 3)])]:
                yield dict(id='four-' + fault + '-' + ''.join(order) + '-' + 'cep'[style],
                           source=prefix + ' '.join(first + last) + '\n}',
                           expected=dict(kind='semantic-or-syntax-rejection', artifact=False))


def expression_cases():
    prefix = ('fnc four(): int {return 4;} fnc f(int a,int b):int{return a*10+b;} '
              'pub fnc main():int{val a=4; val b=2; return f')
    for kind, value in [('variable', 'a'), ('call', 'four()'), ('arithmetic', 'a + 1 - 1')]:
        for style, second in [('colon', 'b: 2'), ('equals', 'b=2'), ('pun', ':b')]:
            yield dict(id='prefix-' + kind + '-' + style,
                       source=prefix + ' ' + value + ' ' + second + '\n}',
                       control=prefix + '(' + value + ', ' + second + ');}',
                       expected=dict(kind='return-i64', decimal='42'))
    for name, call, control in [
        ('nested-first', 'a: (f a=0 b: 4) :b', 'a: f(a=0, b: 4), :b'),
        ('nested-last', ':a b=(f a=0 :b)', ':a, b=f(a=0, :b)'),
        ('nested-both', 'a=(f a=0 b=4) b: (f a=0 b=2)', 'a=f(a=0,b=4), b: f(a=0,b=2)'),
    ]:
        yield dict(id=name, source=prefix + ' ' + call + '\n}', control=prefix + '(' + control + ');}',
                   expected=dict(kind='return-i64', decimal='42'))


def expanded_cases():
    yield from cases()
    yield from four_slot_cases()


def context_cases():
    """Check the user's four call forms as statements and as initializers."""
    main = 'pub fnc main(): int { val host = "api.com"; val port = 443;\n'
    expected = dict(kind='return-i64', decimal='443')
    for name, host, port in [
        ('explicit', 'host: "api.com"', 'port: 443'),
        ('mixed', ':host', 'port: 443'),
        ('puns', ':host', ':port'),
        ('equals', 'host="api.com"', 'port=443'),
    ]:
        bare = f'connect {host} {port}\n'
        control = f'connect({host}, {port});\n'
        # Some profiles require statement calls to return void.
        prefix = 'fnc connect(string host, int port): void { return; }\n' + main
        yield dict(id='statement-' + name, source=prefix + bare + 'return port;}',
                   control=prefix + control + 'return port;}', expected=expected)
        prefix = ('fnc connect(string host, int port): int { '
                  'if (host == "api.com") { return port; } return 0; }\n' + main + 'val result = ')
        yield dict(id='initializer-' + name, source=prefix + bare + 'return result;}',
                   control=prefix + control + 'return result;}', expected=expected)
    prefix = ('fnc check(bool ok, int port): int { if (ok) {return port;} return 0; }\n'
              + main + 'return check')
    yield dict(id='equals-with-equality', source=prefix + ' ok=host == "api.com" :port\n}',
               control=prefix + '(ok=host == "api.com", :port);}', expected=expected)


def inference_cases():
    prefix = ('fnc pick<T,U>(T first, U second): U { return second; } '
              'pub fnc main(): int { val first="api.com"; val second=true; if ((pick')
    suffix = ')) {return 42;} return 0;}'
    for style, args, control in [
        ('mixed', ' second: true first="api.com"', '(second: true, first="api.com")'),
        ('puns', ' :second :first', '(:second, :first)'),
        ('override', ' second=false :first', '(second=false, :first)'),
    ]:
        yield dict(id='two-types-' + style, source=prefix + args + suffix,
                   control=prefix + control + suffix,
                   expected=dict(kind='return-i64', decimal='0' if style == 'override' else '42'))


def dispatch_cases(inherited=False):
    """Exercise lookup beyond a single receiver declaration on supporting compilers."""
    combine = 'combine(int tens, int units): bool { return tens*10 + units == 42; }'
    base = 'define class Base as pub ' + combine + ' end '
    counter = ('define class Counter as final int offset; constructor(int n) { self.offset=n; } '
               'pub read(): bool { return self.offset == 42; } ')
    factory = 'fnc make(int tens, int units): Counter { return new Counter(tens*10 + units); } '
    overload = 'pub static fnc make(int n): Counter { return new Counter(0); } '
    main = 'pub fnc main(): int { val units=2; val tens=4; '
    for name, declarations, callee in [
        ('inherited', base + 'define class Child extends Base as end ', 'c.combine'),
        ('inherited-overload', base + 'define class Child extends Base as '
         'pub combine(int n): int { return 0; } end ', 'c.combine'),
        ('class-static', 'define class Box as pub static fnc ' + combine + ' end ', 'Box.combine'),
        ('static-factory', counter + 'pub static ' + factory + 'end ', 'Counter.make'),
        ('overloaded-static-factory', counter + 'pub static ' + factory + overload + 'end ', 'Counter.make'),
        ('free-factory', counter + 'end ' + factory, 'make'),
    ]:
        if inherited != name.startswith('inherited'):
            continue
        prefix = declarations + main
        if callee == 'c.combine':
            prefix += 'val c=new Child(); '
        if 'factory' in name:
            prefix += 'val c=' + callee
            suffix = '; if (c.read()) {return 42;} return 0;}'
        else:
            prefix += 'if ((' + callee
            suffix = ')) {return 42;} return 0;}'
        for style, args, control in [('mixed', ' units=2 tens:4', '(units=2,tens:4)'),
                                     ('puns', ' :units :tens', '(:units,:tens)')]:
            yield dict(id=name + '-' + style, source=prefix + args + suffix,
                       control=prefix + control + suffix, expected=dict(kind='return-i64', decimal='42'))


def default_cases():
    for kind, param, test, override in [
        ('bool', 'bool ok? = true', 'ok', 'ok=false'),
        ('string', 'string host? = "api.com"', 'host == "api.com"', 'host="local"'),
    ]:
        prefix = ('fnc check(' + param + ', int n): int {if (' + test + ') {return n;} return 0;} '
                  'pub fnc main():int{val n=42; return check')
        for name, args, result in [('implicit', ['n: 42'], '42'), ('pun', [':n'], '42'),
                                   ('override', [':n', override], '0')]:
            yield dict(id='default-' + kind + '-' + name,
                       source=prefix + ' ' + ' '.join(args) + '\n}',
                       control=prefix + '(' + ', '.join(args) + ');}',
                       expected=dict(kind='return-i64', decimal=result))


def diagnostic_cases():
    prefix = 'fnc f(int a, int b):int{return a*10+b;} pub fnc main():int{return f '
    for code, call in [('UNKNOWN', 'a: 4 extra=2'), ('DUPLICATE', 'a: 4 a=2'),
                       ('MISSING', 'a: 4'), ('ORDER', 'a: 4, 2')]:
        yield dict(id='diagnostic-' + code.lower(), source=prefix + call + ';}',
                   expected=dict(kind='semantic-or-syntax-rejection', artifact=False,
                                 code='E_NAMED_' + code))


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


def shared_cases():
    """The cross-compiler baseline. Keep IDs unique when profiles share a process."""
    for label, generate in [
        ('expanded', expanded_cases), ('expressions', expression_cases),
        ('defaults', default_cases), ('diagnostics', diagnostic_cases),
        ('bindings', binding_cases), ('constructors', constructor_cases),
        ('methods', method_cases), ('contexts', context_cases),
    ]:
        for case in generate():
            yield dict(case, id=label + '-' + case['id'])


def run(command, **kwargs):
    return subprocess.run(command, timeout=kwargs.pop("timeout", 180), check=True, **kwargs)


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
                        or b'panicked' in result.stderr
                        or case['expected'].get('code', '').encode() not in result.stderr):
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
    group.add_argument('--shared', action='store_true', help='all eight common profiles in one run')
    group.add_argument('--expanded', action='store_true', help='base and four-slot coverage')
    group.add_argument('--contexts', action='store_true', help='standalone statements, initializers and equality')
    group.add_argument('--inference', action='store_true', help='reordered inference of two type arguments')
    group.add_argument('--dispatch', action='store_true', help='static calls, overloads and factories')
    group.add_argument('--inheritance', action='store_true', help='inherited methods and overloads')
    group.add_argument('--diagnostics', action='store_true', help='require a specific diagnostic code')
    group.add_argument('--defaults', action='store_true', help='bool and string default arguments')
    group.add_argument('--expressions', action='store_true', help='positional expressions and grouped calls')
    group.add_argument('--bindings', action='store_true', help='run generics and literal defaults')
    group.add_argument('--constructors', action='store_true', help='run the explicit constructor cases')
    group.add_argument('--methods', action='store_true', help='run the three extra nominal profile cases')
    parser.add_argument('--shard', metavar='INDEX/COUNT', help='zero-based round-robin subset')
    options = parser.parse_args()
    generate = next((fn for active, fn in [
        (options.shared, shared_cases), (options.expanded, expanded_cases),
        (options.contexts, context_cases),
        (options.inference, inference_cases), (options.dispatch, dispatch_cases),
        (options.inheritance, lambda: dispatch_cases(inherited=True)),
        (options.expressions, expression_cases),
        (options.diagnostics, diagnostic_cases), (options.defaults, default_cases),
        (options.bindings, binding_cases), (options.constructors, constructor_cases),
        (options.methods, method_cases),
    ] if active), cases)
    suite = list(generate())
    if options.shard is not None:
        try:
            index, count = map(int, options.shard.split('/'))
        except ValueError:
            parser.error('expected an integer shard INDEX/COUNT')
        if not 0 <= index < count <= len(suite):
            parser.error('require 0 <= INDEX < COUNT <= suite size')
        suite = suite[index::count]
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
                        value = case['expected'].get('decimal', case['expected'].get('code', 'reject'))
                        encoded = base64.b64encode(case[key].encode()).decode()
                        lines.append(f"{case['id']}-{key} {value} {encoded}\n")
            run([options.jdk / 'bin/java', '--enable-native-access=ALL-UNNAMED',
                 '-cp', str(work) + os.pathsep + options.classpath, 'dev.oreslang.NamedLineRun'],
                input=''.join(lines).encode(), timeout=max(180, len(suite)))
        elif options.backend in ('js', 'rs'):
            run(['node', HERE / 'guest.mjs', options.backend, options.compiler.resolve(), work],
                input=json.dumps(suite).encode(), timeout=max(180, len(suite)))
        else:
            native(options, work, suite)
    print(options.backend, 'passed', len(suite), 'cases including',
          sum('control' in c for c in suite), 'paired controls')


if __name__ == '__main__':
    main()
