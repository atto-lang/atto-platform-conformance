"""Deterministic expansion of the 128 pinned closed-struct cases.

The expected results are literal test vectors. No compiler or selection
algorithm supplies the oracle. Run with python3 -B static_overloads.py.
"""
from hashlib import sha256
from itertools import product
from qualify_structs import cases


def families():
    for style, shape, reverse, name_first in product(
            ('grouped', 'detached', 'with', 'owner'), ('brace', 'end'), (False, True), (False, True)):
        key = f'{style}/{shape}/{"reverse" if reverse else "forward"}/{"names" if name_first else "types"}'
        owner = 'define struct A ' + ('as int n; end' if shape == 'end' else '{ int n; }')
        one = 'x: int' if name_first else 'int x'
        flag = 'x: bool' if name_first else 'bool x'
        two = one + ', ' + ('int y? ??= 3' if name_first else 'y?: int ??= 3')
        ctors = [
            f'({one}) {{self.n=x+1;}}',
            f'({flag}) {{if(x){{self.n=40;}}else{{self.n=41;}}}}',
            f'({two}) {{self.n=x*10+y;}}',
        ]
        methods = [
            f'pick({one}):int {{return self.n+x;}}',
            f'pick({flag}):int {{return self.n+10;}}',
            f'pick({two}):int {{return self.n+x*10+y;}}',
        ]
        if reverse:
            ctors.reverse()
            methods.reverse()
        if style == 'grouped':
            source = owner + ' with {\n' + '\n'.join(
                ['constructor' + c for c in ctors] + ['mtd ' + m for m in methods]) + '\n}'
        else:
            def declaration(c):
                if style == 'owner':
                    return 'constructor (A)' + c.replace(') {', '): self {', 1)
                return 'define constructor on A' + (' with ' if style == 'with' else '') + c
            attachments = '\n'.join([declaration(c) for c in ctors] + [
                'define mtd on A ' + m for m in methods])
            source = attachments + '\n' + owner if reverse else owner + '\n' + attachments
        for label, creation, result, expected in [
            ('exact', '(5)', 'a.n', 6),
            ('direct', '{5}', 'a.n', 5),
            ('bool', '(true)', 'a.n', 40),
            ('named', '(y:2,x:4)', 'a.n', 42),
            ('hole', '(4,_)', 'a.n', 43),
            ('method-exact', '(true)', 'a.pick(2)', 42),
            ('method-bool', '{32}', 'a.pick(false)', 42),
            ('method-named', '{10}', 'a.pick(y:2,x:3)', 42),
            ('method-hole', '{9}', 'a.pick(3,omit)', 42),
            ('empty-shape', '{}', 'a.n', 'E_ARITY'),
            ('wrong-field', '{true}', 'a.n', 'E_TYPE'),
            ('label-twice', '(x:1,x:2)', 'a.n', 'E_DUPLICATE'),
        ]:
            guest = f'\nfnc main():int {{const A a=A::make{creation};return {result};}}\n'
            yield f'families/{key}/{label}', (source+guest).encode(), expected


def controls():
    for mode in ['int x, int y? ??= ', 'x: int, y?: int ??= ']:
        prefix = 'types' if mode.startswith('int') else 'names'
        for label, default, args, expected in [
            ('earlier', 'x+2', '40', 42), ('supplied', 'x+2', '40,0', 0),
            ('reorder', 'x*2', 'y:2,x:4', 2), ('expression', '(x+1)*2', '20,omit', 42),
            ('unused-overflow', '9223372036854775807+1', '1,42', 42),
            ('self', 'self.n', '1,42', 'E_STRUCT_INIT'),
            ('cycle', 'y+1', '1,42', 'E_TYPE'), ('wrong-type', 'true', '1,42', 'E_TYPE')
        ]:
            source = ('define struct A {int n;} with {constructor(' + mode + default + '){self.n=y;}}'
                      'fnc main():int {const A a=A::make(' + args + ');return a.n;}')
            yield 'defaults/' + prefix + '/' + label, source.encode(), expected
    for label, body, expected in [
        ('missing', 'if(x){self.n=1;}else{}', 'E_STRUCT_INIT'),
        ('repeated', 'if(x){self.n=1;}else{self.n=2;self.n=3;}', 'E_STRUCT_INIT'),
        ('escape', 'self.n=self;', 'E_STRUCT_INIT'),
        ('self-read', 'self.n=self.n;', 'E_STRUCT_INIT'),
        ('cycle', 'constructor(x);', 'E_STRUCT_INIT'),
        ('unselected', 'if(x){self.n=42;}else{self.n=9223372036854775807+1;}', 42),
    ]:
        source = ('define struct A as int n; end define constructor on A with (x: bool){' + body +
                  '} fnc main():int {const A a=A::make(true);return a.n;}')
        yield 'initialization/' + label, source.encode(), expected
    for label, source, expected in [
        ('duplicate', 'define struct A {} with {constructor(int x){}} define constructor on A(x: int){}'
                      'fnc main():int{const A a=A::make{};return 42;}', 'E_DUPLICATE'),
        ('generic-method', 'define struct A {} with {mtd read<T>(x: T): int {return 42;}}'
                           'fnc main():int{const A a=A::make{};return a.read(true);}', 42),
        ('preceding-default', 'define struct A {} with {mtd calc(x?: int ??= 20, y?: int ??= x+2): int {return x+y;}}'
                              'fnc main():int{const A a=A::make{};return a.calc();}', 42),
        ('omitted-none', 'define struct A {int n;} with {constructor(x?: int? ?= 1 ??= None)'
                         '{if(x == None){self.n=42;}else{self.n=9;}}}'
                         'fnc main():int{const A a=A::make();return a.n;}', 42),
    ]:
        yield 'extra/' + label, source.encode(), expected


def expanded():
    entries = [*cases(), *families(), *controls()]
    if len(entries) != 538 or len(set(key for key, _, _ in entries)) != len(entries):
        raise ValueError('case count or identity changed')
    if fingerprint(entries) != '85dd1af433a10460071f5a1e6bfacb0379215b8d55cf3ed852fe43ae576757c6':
        raise ValueError('struct source, identity or expectation drift')
    return entries


def fingerprint(entries):
    digest = sha256()
    for key, source, expected in entries:
        for item in (key.encode(), source, str(expected).encode()):
            digest.update(len(item).to_bytes(4, 'big') + item)
    return digest.hexdigest()


if __name__ == '__main__':
    entries = expanded()
    print(fingerprint(entries), len(entries), sum(isinstance(e,int) for _,_,e in entries), 'returns')
