import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

const rows = {
  java: ['jvm','native-image'], graal: ['truffle','jit','hybrid'],
  net: ['native-aot'], rs: ['wasm','native'],
  llvm: ['native'], cranelift: ['native'], forge: ['jit','aot'],
  js: ['node','browser'], wasm: ['node','browser'], wasmtime: ['host'],
  rust: ['native'], mini: ['native'], atto: ['bootstrap'],
  realtime: ['bounded'], hdl: ['simulation']
}
const features = ['Tuples','Borrow','Effects','Isolation','Drain','AOT','ABI','Index','Structs']
const actions = [
  'Run 13 values, 8 rejections and 2 overflows against the pinned tuple corpus.',
  'Exercise move, rollback and release on early exit (#2004).',
  'Reject suspension with a live exclusive loan and accept the released control.',
  'Exercise copy and isolation boundaries under #2305.',
  'Cancel outstanding I/O and require exactly one final release.',
  'Run a sealed artifact without compiler or JIT fallback.',
  'Swap a compatible provider, reject a bad version and recover.',
  'Compare typed symbols and source spans with another producer.',
  'Run 67 struct programs and 48 exact denials, then 13 overload and delegation controls. Qualify each execution mode independently.'
]
const harness = {'net/native-aot':1233,'rs/wasm':2269}
// Bounded guest execution. Keep frontend-only LLVM C/Wasm results and
// supplementary runtime modes in the fixture report, outside release rows.
const partialStructs = new Set([
  'java/jvm','graal/truffle','net/native-aot','rs/native','rs/wasm','forge/aot','js/node'
])
const structReport = 'https://github.com/atto-lang/atto-platform-conformance/blob/main/fixtures/virtual-construction-v1/README.md#closed-struct-results'
const profiles = Object.entries(rows).flatMap(([repo,modes])=>modes.map(mode=>repo+'/'+mode))
const pin = 'd9c3aa4bdb6df10b0a97d384fc5a0d9e7ab09aec'
const matrix = profiles.map(profile=>{
  const [repo] = profile.split('/')
  const cells = features.map(feature=>{
    if(feature==='Structs' && partialStructs.has(profile)) return '[Partial]('+structReport+')'
    if(feature==='Tuples' && Object.hasOwn(harness,profile))
      return '[Harness](https://github.com/atto-lang/atto-source.'+repo+'/pull/'+harness[profile]+')'
    if(repo==='mini' && feature==='Isolation') return 'Excluded'
    return 'Pending'
  })
  return {profile,cells}
})
function audit(bytes) {
  const hash = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  assert.equal(hash,pin,'tuple corpus drift')
  const data = JSON.parse(bytes)
  const ids = new Set()
  for(const [group,count] of Object.entries({positive:13,negative:8,overflow:2})){
    assert.equal(data[group].length,count)
    for(const item of data[group]){
      assert.ok(item.id && item.source && !ids.has(item.id))
      ids.add(item.id)
    }
  }
  return hash
}
const table = cells=>'| '+cells.join(' | ')+' |'
const md = [
  '# Compiler parity','',
  'Each row is a separate target. Pending means no result imported here. Partial links to bounded guest execution with open qualification work. Harness links to a merged test and carries no pass credit. Excluded covers actor isolation in actor-free Mini. Other profile exclusions need individual review.','',
  'Direct Java produces JVM classes for a jar or Native Image. Graal profiles require evidence of Truffle interpretation, optimized guest execution, or a native runtime with guest JIT respectively. Native Image alone cannot establish hybrid execution.','',
  'The pre-split [tuple harness](https://github.com/atto-lang/atto-source.java/pull/3888) uses a polyglot Context. It establishes neither direct bytecode execution nor a specific Graal execution tier.','',
  table(['Profile',...features]),table(features.map(()=> '---').concat('---')),
  ...matrix.map(({profile,cells})=>table([profile,...cells])),'',
  '## First acceptance tests','',
  'Use [virtual construction](../fixtures/virtual-construction-v1/README.md) for Structs. Direct JAR, Truffle, guest JIT, hybrid and Native Image evidence stay separate.','',
  ...features.map((name,i)=>'- **'+name+'** — '+actions[i]),'',
  'See [resource cleanup](https://github.com/atto-lang/atto-platform-conformance/issues/2004) and [actor contracts](https://github.com/atto-lang/atto-platform-conformance/pull/2305). Require compiler commit, profile, fixture and artifact digests, executed steps and case outcomes before promotion. Record expected rejections separately from infrastructure errors.','',
  '## Reproduce','',
  'Run from this directory with Node 20 or newer. The fixture check reads local files only. Supply the Java, .NET and rs copies in that order. Append the Graal copy to audit both siblings. Each must match Git blob '+pin+'.','',
  '~~~sh','node matrix.mjs > README.md','node matrix.mjs check','node matrix.mjs audit "$JAVA_JSON" "$NET_JSON" "$RS_JSON" "$GRAAL_JSON"','node matrix.mjs plan','~~~','',
  'Use node matrix.mjs gaps for a read-only comparison with [compiler parity](https://github.com/orgs/atto-lang/projects/28/views/2). Review gaps before running node matrix.mjs publish with an authorized gh session. Run one publisher at a time. It only adds missing feature/profile drafts to project 28. A failed status assignment leaves an unclassified draft for manual review. Existing cards are never modified.',''
].join('\n')
const drafts = matrix.flatMap(({profile,cells})=>features.map((feature,i)=>({
  key:'['+feature+'] '+profile,
  title:'['+feature+'] '+profile+' — '+(cells[i]==='Excluded'?'actor-free Mini excludes actor messaging':actions[i]),
  status:cells[i]==='Excluded'?'UNSUPPORTED':
    feature==='Structs' && partialStructs.has(profile)?'PARTIAL':'NOT_EXECUTED',
  body:[cells[i],feature==='Structs' && partialStructs.has(profile)
    ?'75 guest results and 53 expected rejections. Repeat on the candidate tree and retain artifact digests.'
    :actions[i],'Attach revision, toolchain, target, fixture digest, executed steps and outcomes. Review profile applicability before qualification.'].join('\n\n')
})))
function missing(items){
  return drafts.filter(d=>{
    const matches=items.filter(i=>i.title===d.key||i.title?.startsWith(d.key+' '))
    assert.ok(matches.length<=1,'duplicate '+d.key)
    return !matches.length
  })
}
function sync(write){
  const gh=(...args)=>JSON.parse(execFileSync('gh',['project',...args,'--format','json'],{encoding:'utf8',maxBuffer:16*1024*1024}))
  const project=(cmd,...args)=>gh(cmd,'28','--owner','atto-lang',...args)
  const view=project('view')
  assert.equal(view.title,'compiler parity')
  assert.equal(view.url,'https://github.com/orgs/atto-lang/projects/28')
  const read=()=>{
    const result=project('item-list','--limit','1000')
    assert.equal(result.items.length,result.totalCount,'incomplete project inventory')
    return missing(result.items)
  }
  const gaps=read()
  if(!write) return console.log(JSON.stringify(gaps,null,2))
  const field=project('field-list','--limit','100').fields.find(f=>f.name==='Parity status')
  const status=new Map(field.options.map(o=>[o.name,o.id]))
  for(const name of ['VERIFIED','PARTIAL','FAILED','NOT_EXECUTED','UNSUPPORTED','NOT_IMPLEMENTED'])
    assert.ok(status.get(name),'missing status '+name)
  for(const d of gaps){
    const item=project('item-create','--title',d.title,'--body',d.body)
    assert.ok(item.id)
    gh('item-edit','--id',item.id,'--project-id',view.id,'--field-id',field.id,'--single-select-option-id',status.get(d.status))
  }
  assert.equal(read().length,0,'missing cards after publication')
}
const [cmd,...files]=process.argv.slice(2)
switch(cmd){
  case undefined: process.stdout.write(md); break
  case 'plan': console.log(JSON.stringify(drafts,null,2)); break
  case 'gaps': sync(false); break
  case 'publish': sync(true); break
  case 'check':
    assert.equal(drafts.length,198)
    assert.equal(drafts.filter(d=>d.key.startsWith('[Structs] ')).length,22)
    for (const a of ['java/jvm','java/native-image','graal/truffle','graal/jit','graal/hybrid']) {
      const gaps = missing([{title:'[Structs] '+a}])
      assert.equal(gaps.filter(d=>d.key.startsWith('[Structs] ')).length,21)
      assert.ok(!gaps.some(d=>d.key==='[Structs] '+a))
    }
    assert.equal(drafts.filter(d=>d.status==='UNSUPPORTED').length,1)
    const partial = drafts.filter(d=>d.status==='PARTIAL')
    assert.equal(partial.length,7)
    assert.ok(partial.every(d=>d.key.startsWith('[Structs] ') && d.body.includes(structReport)))
    for (const profile of ['java/native-image','graal/jit','graal/hybrid','llvm/native','forge/jit','js/browser']) {
      assert.equal(drafts.find(d=>d.key==='[Structs] '+profile).status,'NOT_EXECUTED')
    }
    assert.equal(missing(drafts).length,0)
    assert.equal(missing([{title:'[Borrow] java/jvm — earlier wording'}]).length,197)
    assert.throws(()=>missing([drafts[0],drafts[0]]),/duplicate/)
    assert.equal(Object.keys(rows).length,15)
    assert.equal(new Set(profiles).size,22)
    assert.equal(matrix.flatMap(r=>r.cells).length,198)
    assert.equal(matrix.flatMap(r=>r.cells).filter(c=>c.startsWith('[Harness]')).length,2)
    for (const profile of ['java/jvm','java/native-image','graal/truffle','graal/jit','graal/hybrid']) {
      const expected = Array(features.length).fill('Pending')
      if (profile==='java/jvm' || profile==='graal/truffle') expected[features.indexOf('Structs')]='[Partial]('+structReport+')'
      assert.deepEqual(matrix.find(r=>r.profile===profile).cells,expected)
      const other = profile.startsWith('java/') ? 'graal/truffle' : 'java/jvm'
      const gaps=missing([{title:'[Borrow] '+other}])
      assert.ok(gaps.some(d=>d.key==='[Borrow] '+profile))
      assert.ok(!gaps.some(d=>d.key==='[Borrow] '+other))
    }
    assert.equal(readFileSync(new URL('./README.md',import.meta.url),'utf8'),md)
    break
  case 'audit':
    assert.ok(files.length===3 || files.length===4)
    for(const file of files) console.log(file,audit(readFileSync(file)))
    break
  default: throw Error('unknown command')
}
