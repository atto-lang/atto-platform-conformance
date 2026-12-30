#!/bin/sh
# Run from actor-spawn with paths to atto-source.forge, atto-runtime.wasm,
# atto-source.llvm and atto-source.net respectively. Host ledgers only.
set -eu
test "$#" -eq 4
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
node quota.mjs "$2" > "$d/reference"
test "$(wc -l < "$d/reference")" -eq 24576
g++ -std=c++20 -O2 -pthread -I"$1" quota.cpp -o "$d/forge"
"$d/forge" > "$d/forge.log"
cmp "$d/reference" "$d/forge.log"
g++ -std=c++20 -O2 -pthread -I"$3/src/main/cpp" quota-llvm.cpp -o "$d/llvm"
"$d/llvm" > "$d/llvm.log"
node compare-llvm.mjs "$d/reference" "$d/llvm.log"
cp "$4/runtime/Ores.Net.Runtime/ActorSpawnQuotaGate.cs" Quota.cs "$d/"
echo '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><TreatWarningsAsErrors>true</TreatWarningsAsErrors></PropertyGroup></Project>' > "$d/Gate.csproj"
dotnet build "$d/Gate.csproj" -c Release -p:NuGetAudit=false
dotnet "$d/bin/Release/net10.0/Gate.dll" > "$d/net.log"
cmp "$d/reference" "$d/net.log"
echo "PASS 4096 post-init histories, 24576 transitions per host. LLVM status distinctions reported above."
