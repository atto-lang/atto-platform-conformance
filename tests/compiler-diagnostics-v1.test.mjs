import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifiesUnresolvedName as qualifies} from '../src/compiler-diagnostics-v1.mjs';
const file = 'src/main.atto', source = '// é\r\nmissing';
const startByte = Buffer.byteLength('// é\r\n'), endByte = startByte + 7;
const primary = {file,startByte,endByte};
const record = {schemaVersion:1,code:'ATTO-E-NAME-UNRESOLVED',severity:'error',
  phase:'resolve',message:"Cannot resolve name 'missing'.",subject:'missing',
  primary,related:[],fixes:[]};
const candidate = {source,file,expected:{subject:'missing',startByte,endByte},
  records:[record],exitCode:1,artifactPublished:false,diagnosticsComplete:true};
const withRecord = changes => ({...candidate,records:[{...record,...changes}]});
test('exact primary identity passes regardless of wording',()=>{
  assert.equal(qualifies(candidate),true);
  assert.equal(qualifies(withRecord({message:"Nombre no definido: missing"})),true);
});
for (const [name,input] of Object.entries({
  warning:withRecord({severity:'warning'}),
  wrongCode:withRecord({code:'ATTO-E-TYPE-MISMATCH',phase:'type'}),
  wrongPhase:withRecord({phase:'parse'}),
  wrongSubject:withRecord({subject:'other'}),
  wrongCase:withRecord({subject:'Missing'}),
  substring:withRecord({subject:'miss'}),
  wrongFile:withRecord({primary:{...primary,file:'other.atto'}}),
  absolutePath:{...candidate,file:'/src/main.atto'},
  traversal:{...candidate,file:'src/../main.atto'},
  wrongOffset:withRecord({primary:{...primary,startByte:startByte-1}}),
  splitUTF8:withRecord({primary:{...primary,startByte:4}}),
  outsideSource:withRecord({primary:{...primary,endByte:999}}),
  reversedSpan:withRecord({primary:{...primary,startByte:endByte,endByte:startByte}}),
  wrongExpectedSpan:{...candidate,expected:{...candidate.expected,startByte:startByte-1}},
  missingPrimary:withRecord({primary:null}),
  wrongVersion:withRecord({schemaVersion:2}),
  emptyMessage:withRecord({message:' '}),
  escapeMessage:withRecord({message:'bad\x1b[31m'}),
  oversizedMessage:withRecord({message:'a'.repeat(4097)}),
  malformedRelated:withRecord({related:[{span:{...primary,endByte:999},message:'note'}]}),
  unsupportedFixes:withRecord({fixes:[{}]}),
  successfulExit:{...candidate,exitCode:0},
  missingExit:{...candidate,exitCode:null},
  signal:{...candidate,signal:'SIGKILL'},
  spawnFailure:{...candidate,processError:'ENOENT'},
  publishedArtifact:{...candidate,artifactPublished:true},
  unknownArtifact:{...candidate,artifactPublished:undefined},
  incomplete:{...candidate,diagnosticsComplete:false},
  noRecords:{...candidate,records:[]},
  extraError:{...candidate,records:[record,record]},
  oversizedStream:{...candidate,records:Array(257).fill(record)},
  unsupported:{...candidate,records:[record,{...record,code:'ATTO-E-CAPABILITY-UNSUPPORTED',phase:'capability'}]},
  internal:{...candidate,records:[record,{...record,code:'ATTO-E-INTERNAL',phase:'internal'}]},
  io:{...candidate,records:[record,{...record,code:'ATTO-E-IO',phase:'io'}]},
  secondaryOnly:withRecord({subject:'other',related:[{span:primary,message:'missing'}]})
})) test('reject '+name,()=>assert.equal(qualifies(input),false));
test('valid related note and warning cannot replace the primary error',()=>{
  const warning={...record,severity:'warning',message:'Additional diagnostic'};
  assert.equal(qualifies({...candidate,records:[warning,record]}),true);
  assert.equal(qualifies({...candidate,records:[warning]}),false);
});
test('bounded exhaustive perturbation of primary range and subject',()=>{
  let accepted=0, cases=0;
  for(let start=0;start<=endByte+1;start++)
    for(let end=0;end<=endByte+1;end++)
      for(const subject of ['missing','Missing','other']){
        const ok=qualifies(withRecord({primary:{file,startByte:start,endByte:end},subject}));
        assert.equal(ok,start===startByte && end===endByte && subject==='missing');
        accepted+=Number(ok); cases++;
      }
  assert.equal(accepted,1);
  assert.equal(cases,3*(endByte+2)**2);
});
