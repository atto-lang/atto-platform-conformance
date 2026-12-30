// Differential harness, not an independent backend parser. Use only trusted
// local checkouts: node tests/regex-native-bridge.mjs JS RUST LLVM JAVA
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [js,rs,cpp,jvm]=process.argv.slice(2);
assert(js&&rs&&cpp&&jvm,'expected JS, Rust, LLVM and Java checkout paths');
const moduleAt=name=>import(pathToFileURL(resolve(js,'src',name)));
const {compileToProgramIRV2,compileProgramIRV2}=await moduleAt('program-v2.mjs');
const {regexDispatch}=await moduleAt('regex-dispatch-v1.mjs');
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const examples=JSON.parse(read('../contracts/regex-bang-patterns-v1.json')).cases.find(c=>c.id==='regex-bang-full').examples;
assert.equal(examples.length,14);
const programs=[];
async function lower(source,cases) {
  const ir=compileToProgramIRV2(source);
  const esm=compileProgramIRV2(JSON.parse(JSON.stringify(ir)));
  const ref=await import('data:text/javascript,'+encodeURIComponent(esm));
  assert.equal(ir.functions.length,1);
  const f=ir.functions[0];
  assert.equal(f.name,'classify');
  const dynamic=f.params.length===1;
  assert.equal(f.params.length,dynamic?1:0);
  const m=dynamic?f.body.body:f.body;
  if(dynamic){
    assert.equal(f.body.kind,'stringLocal');
    assert.deepEqual(f.body.init,{kind:'pipeString',segments:['',''],holes:[{type:'int',value:{kind:'param',index:0}}]});
    assert.deepEqual(m.subject,{kind:'stringCapture',slot:f.body.slot});
  }else assert.equal(m.subject.kind,'string');
  assert.equal(m.kind,'match');
  assert.equal(m.subjectType,'string');
  const fallback=m.arms.at(-1).value===null;
  const sources=m.arms.filter(a=>a.value!==null).map(a=>a.value);
  const values=m.arms.map(a=>{
    assert.equal(a.body.kind,'int');
    const v=Number(a.body.value);
    assert(Number.isSafeInteger(v)&&v>=0&&v<=2147483647);
    return v;
  });
  const d=regexDispatch(sources,m.first,fallback,assert.fail);
  // Split the surrogate gap even if the JS interval spans it. Replicate
  // the transition column for the two remaining valid scalar intervals.
  const bounds=[],cols=[];
  for(const [k,lo] of d.cuts.entries()){
    const hi=(d.cuts[k+1]??0x110000)-1;
    for(const [a,b] of [[0,0xd7ff],[0xe000,0x10ffff]]){
      if(lo>b||hi<a)continue;
      bounds.push([Math.max(a,lo),Math.min(b,hi)]);cols.push(k);
    }
  }
  const rows=d.rows.flatMap(row=>cols.map(k=>row[k]));
  const flags=values.map((_,arm)=>d.winners.map(w=>w===arm));
  // Independent finite certificate: every scalar interval covers its
  // intended domain, never straddles a source cut and copies every row.
  let next=0;
  for(const [j,[a,b]] of bounds.entries()){
    assert.equal(a,next);
    assert(a<=b && (b<0xd800 || a>=0xe000) && b<=0x10ffff);
    next=b===0xd7ff?0xe000:b+1;
    const k=d.cuts.findLastIndex(v=>v<=a);
    assert(k>=0 && (k+1===d.cuts.length || b<d.cuts[k+1]));
    for(const [q,row] of d.rows.entries()){
      assert.equal(rows[q*bounds.length+j],row[k]);
      assert(Number.isInteger(row[k])&&row[k]>=0&&row[k]<d.rows.length);
    }
  }
  assert.equal(next,0x110000);
  assert.equal(d.rows.length,d.winners.length);
  for(const [q,w] of d.winners.entries()){
    assert.equal(flags.filter(f=>f[q]).length,1);
    assert.equal(flags.findIndex(f=>f[q]),w);
  }
  for(const [n,expected] of cases){
    assert.equal(ref.classify(...(dynamic?[n]:[])),BigInt(expected));
  }
  programs.push({dynamic,cases,bounds,rows,flags,values,cps:dynamic?[]:Array.from(m.subject.value,c=>c.codePointAt(0))});
}
for(const {source,input,expected} of examples){
  assert.equal(typeof expected,'boolean');
  await lower('const Regex rx = Regex('+JSON.stringify(source)+'); define pub fnc classify(): int { return match<int> '+
    JSON.stringify(input)+' over regex! rx -> 1, _ -> 0 end; }',[[0n,Number(expected)]]);
}
const fixture=read('../fixtures/regex-bang/mixed-array.atto');
const ns=[-(1n<<63n),...Array.from({length:501},(_,i)=>BigInt(i-250)),(1n<<63n)-1n];
await lower(fixture,ns.map(n=>[n,n<0n?7:42]));
await lower(fixture.replace('-[0-9]+','[0-9]{2}').replace('match<int> s','match<int> first s')
  .replace('ps[2] -> 42,\n    p -> 7','p -> 7,\n    ps[2] -> 42'),
  ns.map(n=>[n,n<0n?0:n>=10n&&n<=99n?7:42]));
const count=programs.reduce((s,p)=>s+p.cases.length,0);
assert.equal(count,1020);
function kernel(root,file,sha,marker){
  const src=readFileSync(join(root,'verification',file));
  const id=createHash('sha1').update('blob '+src.length+'\0').update(src).digest('hex');
  assert.equal(id,sha,file+' needs requalification');
  const parts=src.toString().split(marker);
  assert.equal(parts.length,2);
  return parts[0];
}
let rust=kernel(rs,'regex_scalar_dfa_v1.rs','30603777b0659dcf20e928377f76f51ec949ba00','fn main()');
let native=kernel(cpp,'regex_scalar_dfa_v1.cpp','a21731dd8aa2ca877d20607b19d134c37e27bc98','static void require');
let java=kernel(jvm,'RegexScalarDfaV1.java','c8e179cc0afe0b1b6dda3735a5287fddf3ffa535','    public static void main');
rust+='\nfn main(){let mut total=0;\n';
native+='\nint main(){int total=0;\n';
java+='\n    public static void main(String[] args){int total=0;\n';
const inputs=[];
for(const [i,p] of programs.entries()){
  const {dynamic,bounds,rows,flags,values,cps,cases}=p;
  for(const [n,v] of cases)inputs.push([i,n.toString(),v].join(' '));
  const pairs=bounds.map(([a,b])=>'('+a+','+b+')');
  const arrays=bounds.map(([a,b])=>'{'+a+','+b+'}');
  rust+='{let machines=['+flags.map(f=>'Dfa::new(&['+pairs+'],&['+rows+'],&['+f+'],0).unwrap()')+'];\n';
  native+='{std::vector<Dfa> machines={'+flags.map(f=>'Dfa({'+arrays+'},{'+rows+'},{'+f.map(Number)+'},0)')+'};\n';
  java+='{RegexScalarDfaV1[] machines={'+flags.map(f=>'new RegexScalarDfaV1(new int[]{'+bounds.flat()+'},new int[]{'+rows+'},new boolean[]{'+f+'},0)')+'};\n';
  rust+='for _ in 0..'+cases.length+'{let mut line=String::new();std::io::stdin().read_line(&mut line).unwrap();let mut it=line.split_whitespace();assert_eq!(it.next(),Some("'+i+'"));let n=it.next().unwrap().parse::<i64>().unwrap();let want=it.next().unwrap().parse::<i32>().unwrap();let _=n;let s='+
    (dynamic?'n.to_string()':'['+cps+'].into_iter().map(|x|char::from_u32(x).unwrap()).collect::<String>()')+';\n';
  native+='for(int j=0;j<'+cases.length+';j++){int id,want;std::int64_t n;if(!(std::cin>>id>>n>>want)||id!='+i+')return 1;auto decimal=std::to_string(n);std::u32string s'+
    (dynamic?'(decimal.begin(),decimal.end())':'={'+cps+'}')+';\n';
  java+='for(int j=0;j<'+cases.length+';j++){if(scan.nextInt()!='+i+')throw new AssertionError();long n=scan.nextLong();int want=scan.nextInt();String s='+
    (dynamic?'Long.toString(n)':'new String(new int[]{'+cps+'},0,'+cps.length+')')+';\n';
  rust+='let len=s.chars().count() as u64;let mut hits=0;let values=['+values+'];for (k,d) in machines.iter().enumerate(){let (out,used)=d.run(&s,len);assert_eq!(used,len);if len>0{assert_eq!(d.run(&s,len-1),(Outcome::Budget,len-1));}if out==Outcome::Match{assert_eq!(values[k],want);hits+=1;}else{assert_eq!(out,Outcome::NoMatch);}}assert_eq!(hits,1);total+=1;}}\n';
  native+='int hits=0;int values[]={'+values+'};for(std::size_t k=0;k<machines.size();k++){auto &d=machines[k];auto r=d.run(s,s.size());if(r.used!=s.size())return 2;if(!s.empty()){auto b=d.run(s,s.size()-1);if(b.kind!=Dfa::Outcome::budget||b.used!=s.size()-1)return 3;}if(r.kind==Dfa::Outcome::match){if(values[k]!=want)return 4;hits++;}else if(r.kind!=Dfa::Outcome::no_match)return 5;}if(hits!=1)return 6;total++;}}\n';
  java+='int len=s.codePointCount(0,s.length()),hits=0;int[] values={'+values+'};for(int k=0;k<machines.length;k++){var d=machines[k];var r=d.run(s,len);if(r.used()!=len)throw new AssertionError();if(len>0&&!d.run(s,len-1).equals(new Result(Outcome.BUDGET,len-1)))throw new AssertionError();if(r.kind()==Outcome.MATCH){if(values[k]!=want)throw new AssertionError();hits++;}else if(r.kind()!=Outcome.NO_MATCH)throw new AssertionError();}if(hits!=1)throw new AssertionError();total++;}}\n';
}
rust+='println!("{}",total);}';
native+='std::cout<<total<<"\\n";}';
java=java.replace('int total=0;', 'int total=0;java.util.Scanner scan=new java.util.Scanner(System.in,java.nio.charset.StandardCharsets.UTF_8).useLocale(java.util.Locale.ROOT);')+'System.out.println(total);}}';
const dir=mkdtempSync(join(tmpdir(),'atto-regex-'));
function run(file,args,input){
  return execFileSync(file,args,{cwd:dir,input,encoding:'utf8',timeout:120000,stdio:['pipe','pipe','inherit']});
}
try{
  for(const [file,code] of [['guest.rs',rust],['guest.cpp',native],['RegexScalarDfaV1.java',java]])writeFileSync(join(dir,file),code);
  const stdin=inputs.join('\n')+'\n';
  function test(name,exe,args){
    assert.equal(run(exe,args,stdin).trim(),String(count));
    console.log(name,count,'results agree with compiled JS and expected outputs');
  }
  run('rustc',['--edition=2021','-Dwarnings','-O','guest.rs','-o','rs-guest']);
  test('Rust','./rs-guest',[]);
  run(process.env.CXX||'g++',['-std=c++20','-O1','-Wall','-Wextra','-Werror','-fsanitize=address,undefined','-fno-sanitize-recover=all','-fno-omit-frame-pointer','-no-pie','guest.cpp','-o','cpp-guest']);
  test('C++','./cpp-guest',[]);
  run('java',['-m','jdk.compiler/com.sun.tools.javac.Main','-Xlint:all','-Werror','RegexScalarDfaV1.java']);
  test('JVM','java',['-cp','.','RegexScalarDfaV1']);
}finally{rmSync(dir,{recursive:true,force:true});}
