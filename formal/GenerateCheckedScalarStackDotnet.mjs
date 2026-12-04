// Actual .NET typed CIL compiler guest, linked into a managed and NativeAOT
// test host. The host only calls generated methods and compares the reference.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,join} from "node:path";
const [vectorsPath,outDir]=process.argv.slice(2);
const v=JSON.parse(readFileSync(vectorsPath,"utf8"));
assert.equal(v.schema,"checked-scalar-stack-probes-v1");assert.equal(v.cases.length,182);
assert.equal(v.cases.filter(c=>c.status===70).length,54);
const d=resolve(outDir);mkdirSync(d,{recursive:true});
// 17 chunks of 15 = 255 checked additions. Bound both syntax and AST depth.
let group="a";for(let i=0;i<5;i++)group="chunk("+group+")";
let chunks="a";for(let i=0;i<3;i++)chunks="chunk_group("+chunks+")";for(let i=0;i<2;i++)chunks="chunk("+chunks+")";
writeFileSync(join(d,"guest.atto"),"fnc chunk(int a): int { return a"+"+1".repeat(15)+"; }\n"+
 "fnc chunk_group(int a): int { return "+group+"; }\n"+
 "pub fnc chain(int a): int { return "+chunks+"; }\n"+
 "fnc choose_branch(int a,int b,int s): int { if a eq b then return b-a; fi return s-b; }\n"+
 "pub fnc branch(int a,int b): int { return choose_branch(a,b,a+b); }\n"+
 "pub fnc main(): int { return 42; }\n");
const lit=s=>{assert(/^-?\d+$/.test(s));const n=BigInt(s);assert(n>=-(1n<<63n)&&n<(1n<<63n));return n===-(1n<<63n)?"long.MinValue":s+"L";};
const rows=v.cases.map(c=>`    ( ${c.probe==="chain"?"true":"false"}, ${lit(c.inputs[0])}, ${lit(c.inputs[1]??"0")}, ${c.status===70?"true":"false"}, ${lit(c.out)} ),`).join("\n");
writeFileSync(join(d,"Program.cs"),`using System;
internal static class Program {
  static int Main() {
    (bool chain,long a,long b,bool overflow,long expected)[] rows = {
${rows}
    };
    int pass=0,traps=0,fail=0;
    foreach(var r in rows) {
      try {
        long actual=r.chain?AttoGenerated.Functions.chain(r.a):AttoGenerated.Functions.branch(r.a,r.b);
        if(!r.overflow && actual==r.expected) pass++;
        else { fail++; Console.Error.WriteLine($"Mismatch {r.chain} {r.a} {r.b}: {actual}"); }
      } catch(OverflowException) {
        if(r.overflow){pass++;traps++;}
        else{fail++;Console.Error.WriteLine($"Unexpected overflow {r.a} {r.b}");}
      } catch(Exception e) {fail++;Console.Error.WriteLine(e.GetType().FullName);}
    }
    Console.WriteLine($"DOTNET_SCALAR_OUTCOMES pass={pass} traps={traps} fail={fail}");
    return pass==182 && traps==54 && fail==0 ? 0 : 1;
  }
}
`);
writeFileSync(join(d,"GuestProbe.csproj"),`<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><TreatWarningsAsErrors>true</TreatWarningsAsErrors><IsAotCompatible>true</IsAotCompatible></PropertyGroup>
<ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup>
</Project>
`);
