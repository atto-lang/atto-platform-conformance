import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

const rows = {
  java: ['jvm','native-image'], net: ['native-aot'], rs: ['wasm','native'],
  llvm: ['native'], cranelift: ['native'], forge: ['jit','aot'],
  js: ['node','browser'], wasm: ['node','browser'], wasmtime: ['host'],
  rust: ['native'], mini: ['native'], atto: ['bootstrap'],
  realtime: ['bounded'], hdl: ['simulation']
}
const features = ['Tuples','Borrow','Effects','Isolation','Drain','AOT','ABI','Index']
const actions = [
  'Run 13 values, 8 rejections and 2 overflows against the pinned tuple corpus.',
  'Exercise move, rollback and release on early exit (#2004).',
  'Reject suspension with a live exclusive loan and accept the released control.',
  'Exercise copy and isolation boundaries under #2305.',
  'Cancel outstanding I/O and require exactly one final release.',
  'Run a sealed artifact without compiler or JIT fallback.',
  'Swap a compatible provider, reject a bad version and recover.',
  'Compare typed symbols and source spans with another producer.'
]
const harness = {'java/jvm':3888,'net/native-aot':1233,'rs/wasm':2269}
const profiles = Object.entries(rows).flatMap(([repo,modes])=>modes.map(mode=>repo+'/'+mode))
const pin = 'd9c3aa4bdb6df10b0a97d384fc5a0d9e7ab09aec'
const matrix = profiles.map(profile=>{
  const [repo] = profile.split('/')
  const cells = features.map(feature=>{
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
  'Each row is a separate target. Pending means no result imported here. Harness links to a merged test and carries no pass credit. Excluded covers actor isolation in actor-free Mini. Other profile exclusions need individual review.','',
  table(['Profile',...features]),table(features.map(()=> '---').concat('---')),
  ...matrix.map(({profile,cells})=>table([profile,...cells])),'',
  '## First acceptance tests','',
  ...features.map((name,i)=>'- **'+name+'** — '+actions[i]),'',
  'See [resource cleanup](https://github.com/atto-lang/atto-platform-conformance/issues/2004) and [actor contracts](https://github.com/atto-lang/atto-platform-conformance/pull/2305). Require compiler commit, profile, fixture and artifact digests, executed steps and case outcomes before promotion. Record expected rejections separately from infrastructure errors.','',
  '## Reproduce','',
  'Run from this directory with Node 20 or newer. The fixture check reads local files only. Supply the Java, .NET and rs copies in that order. Each must match Git blob '+pin+'.','',
  '~~~sh','node matrix.mjs > README.md','node matrix.mjs check','node matrix.mjs audit "$JAVA_JSON" "$NET_JSON" "$RS_JSON"','node matrix.mjs plan','~~~','',
  'After checking the plan, run node matrix.mjs publish with a GitHub CLI session authorized for organization Projects. Creates a new compiler parity project or resumes its existing open project by exact title. Adds one draft per profile and skips existing titles. Existing drafts are never overwritten.',''
].join('\n')
const drafts = matrix.map(({profile,cells})=>({
  title:'[parity] '+profile,
  body:features.map((f,i)=>'- '+f+' — '+cells[i]+(cells[i]==='Excluded'?'':' · '+actions[i])).join('\n')
    .replaceAll('(#2004)','(atto-lang/atto-platform-conformance#2004)').replaceAll('under #2305','under atto-lang/atto-platform-conformance#2305')
}))
function publish(){
  const gh=(...args)=>JSON.parse(execFileSync('gh',['project',...args,'--owner','atto-lang','--format','json'],{encoding:'utf8'}))
  const title='compiler parity'
  const list=gh('list','--limit','1000')
  assert.equal(list.projects.length,list.totalCount)
  const matches=list.projects.filter(p=>p.title===title)
  assert.ok(matches.length<=1,'ambiguous project')
  const project=matches[0]??gh('create','--title',title)
  const number=String(project.number)
  console.log(project.url)
  const items=gh('item-list',number,'--limit','1000')
  assert.equal(items.items.length,items.totalCount)
  for(const draft of drafts) if(!items.items.some(i=>i.title===draft.title))
    gh('item-create',number,'--title',draft.title,'--body',draft.body)
  const after=gh('item-list',number,'--limit','1000')
  for(const draft of drafts) assert.equal(after.items.filter(i=>i.title===draft.title).length,1)
}
const [cmd,...files]=process.argv.slice(2)
switch(cmd){
  case undefined: process.stdout.write(md); break
  case 'plan': console.log(JSON.stringify(drafts,null,2)); break
  case 'publish': publish(); break
  case 'check':
    assert.equal(Object.keys(rows).length,14)
    assert.equal(new Set(profiles).size,19)
    assert.equal(matrix.flatMap(r=>r.cells).length,152)
    assert.equal(matrix.flatMap(r=>r.cells).filter(c=>c.startsWith('[Harness]')).length,3)
    assert.equal(readFileSync(new URL('./README.md',import.meta.url),'utf8'),md)
    break
  case 'audit':
    assert.equal(files.length,3)
    for(const file of files) console.log(file,audit(readFileSync(file)))
    break
  default: throw Error('unknown command')
}
