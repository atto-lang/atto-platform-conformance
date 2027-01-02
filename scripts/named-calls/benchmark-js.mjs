// Compare compiler work for the same programs. No wall-time threshold on shared runners.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = process.argv[2];
if (!root) throw new Error('supply the path to atto-source.js');
const {compileProgramV2} = await import(pathToFileURL(resolve(root, 'src/program-v2.mjs')));
const count = 256;
const rounds = 12;
function unit(bare) {
  const functions = ['fnc combine(int a, int b):int{return a*10+b;}'];
  for (let i = 0; i < count; i++) {
    const call = bare ? 'combine :b a=4' : 'combine(:b,a=4);';
    functions.push('fnc caller'+i+'(int b):int{return '+call+'\n}');
  }
  functions.push('pub fnc main():int{return caller0(2);}');
  return functions.join('\n');
}
const inputs = {bare: unit(true), control: unit(false)};
const output = compileProgramV2(inputs.control);
assert.equal(compileProgramV2(inputs.bare), output);
const module = await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
assert.equal(module.main(), 42n);
const samples = {bare: [], control: []};
for (let i = 0; i < rounds + 2; i++) {
  for (const key of (i % 2 ? ['control','bare'] : ['bare','control'])) {
    const start = process.cpuUsage();
    const artifact = compileProgramV2(inputs[key]);
    const cpu = process.cpuUsage(start);
    assert.equal(artifact, output);
    if (i >= 2) samples[key].push(cpu.user + cpu.system);
  }
}
function summary(key) {
  const values = samples[key].sort((a, b) => a-b);
  const median = (values[rounds/2 - 1] + values[rounds/2])/2;
  return {sourceBytes: Buffer.byteLength(inputs[key]), medianProcessCpuUs: median,
          samplesUs: values};
}
console.log(JSON.stringify({
  node: process.version, platform: process.platform, arch: process.arch,
  callsPerUnit: count, rounds, combinedProcessPeakRssKiB: process.resourceUsage().maxRSS,
  bare: summary('bare'), control: summary('control'),
  identicalArtifactSha256: createHash('sha256').update(output).digest('hex')
}, null, 2));
