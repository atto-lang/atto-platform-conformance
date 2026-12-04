import copy
import hashlib
import unittest
from index_immutable_local_projection_v1 import SOURCE, EXPECTED, verify_local, canonical

class ImmutableLocal(unittest.TestCase):
    def test_exact_inventory(self):
        source=SOURCE.encode()
        unit='src/日本😀'
        prefix=[dict(kind='unit',schema='atto-index-facts-v1',unit=unit,compiler='atto-source.js',
                     source_sha256=hashlib.sha256(source).hexdigest(),outcome='accepted',diagnostic=None,compiler_version='test'),
                dict(kind='function',id='main/0',qname='main',arity=0,owner='top',ret='int',suspends=False,coverage='partial')]
        body=[]
        for kind,*v in EXPECTED:
            if kind=='local':
                body.append(dict(kind='binding',role='local',**dict(zip(('id','fn','name','type','param_index','mutable'),v))))
            else:
                keys=('fn','binding','access') if kind=='ref' else ('fn','dst','src','rel')
                body.append(dict(kind=kind,guard=None,**dict(zip(keys,v))))
        def check(rows, headers=prefix):
            facts=('\n'.join(map(canonical,headers+rows))+'\n').encode()
            return verify_local('js',unit,source,facts)
        digest=check(body)['local_projection_sha256']
        self.assertEqual(check(list(reversed(body)))['local_projection_sha256'],digest)
        for mask in range(1<<len(body)):
            subset=[r for i,r in enumerate(body) if mask&(1<<i)]
            if mask==(1<<len(body))-1:
                self.assertEqual(check(subset)['local_projection_sha256'],digest)
            else:
                with self.assertRaises(ValueError):check(subset)
        for row in body:
            with self.assertRaises(ValueError):check(body+[row])
        mutations=[(0,'mutable',True),(0,'mutable',0),(0,'param_index',0),(0,'role','param'),
                   (1,'id','main/0#x@0'),(2,'access','read'),(3,'guard','forged'),
                   (7,'rel','COPIED_FROM'),(8,'dst','main/0#x@0'),(8,'src','main/0#x@0')]
        for index,key,value in mutations:
            altered=copy.deepcopy(body);altered[index][key]=value
            with self.assertRaises(ValueError):check(altered)
        for kind in ('call','site','guard','field_ref','unit'):
            with self.assertRaises(ValueError):check(body+[dict(kind=kind)])
        full=copy.deepcopy(prefix);full[1]['coverage']='full'
        with self.assertRaises(ValueError):check(body,full)
        print('IMMUTABLE_LOCAL_ORACLE subsets=512 duplicates=9 mutations=16')

if __name__=='__main__':unittest.main()
