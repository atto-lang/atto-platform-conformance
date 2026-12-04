"""Independent immutable local fact projection, not full index admission."""
import hashlib
import json
import sys
from index_declaration_projection_v1 import canonical, verify, bounded, require, strict_pairs, reject_constant

CASE = 'immutable_local_lineage'
SOURCE = 'fnc main(): int { val int x = 10; val int y = x + x; return y; }\n'
DECLARATIONS = [['function','main/0','main',0,'top','int',False]]
CASES = {CASE: (SOURCE, DECLARATIONS)}
# Independently authored exact multiset. Local names, roles, access,
# mutability and repeated reads are not inferred from producer output.
EXPECTED = [
    ['local','main/0#x@0','main/0','x','int',None,False],
    ['local','main/0#y@0','main/0','y','int',None,False],
    ['ref','main/0','main/0#x@0','write'],
    ['ref','main/0','main/0#x@0','read'],
    ['ref','main/0','main/0#x@0','read'],
    ['ref','main/0','main/0#y@0','write'],
    ['ref','main/0','main/0#y@0','read'],
    ['flow','main/0','main/0#y@0','main/0#x@0','DERIVED_FROM'],
    ['flow','main/0','main/0#return','main/0#y@0','COPIED_FROM'],
]

def verify_local(producer, unit, source, facts):
    receipt = verify(producer, CASE, unit, source, facts, cases=CASES)
    records = [json.loads(line, object_pairs_hook=strict_pairs, parse_constant=reject_constant)
               for line in facts.decode('utf-8','strict').split('\n') if line.strip()]
    projected = []
    for r in records[1:]:
        kind = r['kind']
        if kind == 'function':
            require(r.get('coverage') == 'partial', 'unsupported completeness claim')
            continue
        if kind == 'binding':
            require(r.get('role') == 'local', 'unexpected binding role')
            row = ['local'] + [r[k] for k in ('id','fn','name','type','param_index','mutable')]
        elif kind in ('ref','flow'):
            require('guard' in r and r['guard'] is None, 'unexpected guarded lineage')
            fields = ('fn','binding','access') if kind == 'ref' else ('fn','dst','src','rel')
            row = [kind] + [r[k] for k in fields]
        else:
            raise ValueError('unexpected fact kind in closed local fixture')
        projected.append(canonical(row))
    actual = sorted(projected)
    require(actual == sorted(map(canonical, EXPECTED)), 'local lineage multiset differs')
    receipt.update(schema='atto-independent-immutable-local-receipt-v1',
                   local_rows=len(actual),
                   local_projection_sha256=hashlib.sha256(canonical(actual).encode('ascii')).hexdigest(),
                   scope='closed immutable local binding/ref/flow projection; not ownership, guest or full index admission')
    return receipt

if __name__ == '__main__':
    if sys.argv[1:] == ['source']:
        sys.stdout.buffer.write(SOURCE.encode('utf-8'))
    elif len(sys.argv) == 6 and sys.argv[1] == 'verify':
        _,_,producer,unit,source,facts = sys.argv
        print(canonical(verify_local(producer,unit,bounded(source),bounded(facts))))
    else:
        raise ValueError('usage: source | verify PRODUCER UNIT SOURCE FACTS')
