// Run the shared corpus against one named executable or ESM compiler.
// Compiler output is executed only for pinned, positive sources.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const [, , profile, driver] = process.argv;
assert.equal(process.argv.length, 4, 'expected profile and compiler path');
assert.ok(['js/node','rs/wasm','rs/js','llvm/wasm','llvm/native-c'].includes(profile));
const compiler = resolve(driver);
const js = profile === 'js/node' ? await import(pathToFileURL(compiler)) : null;
const cases = JSON.parse(execFileSync('python3', ['-B', '-c', [
    'from qualify_structs import records',
    'import json',
    'print(json.dumps([(k,s.decode(),v,r) for k,s,v,r in records()]))'
].join('\n')], { cwd:fileURLToPath(new URL('.', import.meta.url)), encoding:'utf8' }));
assert.equal(cases.length, 128);
assert.equal(new Set(cases.map(c => c[0])).size, 128);
const work = mkdtempSync(join(tmpdir(), 'atto-structs-'));
const native = profile === 'llvm/native-c';
const esm = profile === 'rs/js';

function attached(key, source, expected, reason) {
    const compile = () => js.compileAttachedStruct(source, {
        omissionDefaults: true,
        genericOverloads: key.startsWith('generic-overloads/'),
        constructorDelegation: key.startsWith('overloads/')
    });
    if (typeof expected === 'string') {
        const detail = reason ?? ({
            E_DUPLICATE:'duplicate constructor',
            E_STRUCT_INIT:'constructor delegation cycle',
            E_AMBIGUOUS:'ambiguous overload'
        })[expected];
        assert.ok(detail, key);
        assert.throws(compile, e => e.message.startsWith('E_ATTACHED_STRUCT:') &&
            (e.message.includes(detail) || (detail === 'missing argument' &&
                e.message.includes('missing required parameter'))), key);
        return;
    }
    const code = compile();
    assert.equal(compile(), code, key);
    return code;
}

function run(command, args, status = 0) {
    const result = spawnSync(command, args, { encoding:'utf8', timeout:30000 });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, status, result.stderr);
    return result;
}

async function verify(i, key, source, expected, reason) {
    const input = join(work, i + '.atto');
    const output = input + (native ? '.c' : (esm || js) ? '.mjs' : '.wasm');
    const reject = typeof expected === 'string';
    if (js) {
        const code = attached(key, source, expected, reason);
        if (reject) return;
        writeFileSync(output, code, { flag:'wx' });
    } else {
        writeFileSync(input, source, { flag:'wx' });
        const flags = native ? ['--emit=struct-native-c'] : esm ? ['--emit=js'] : [];
        const result = run(compiler, [...flags, input, '-o', output], reject ? 1 : 0);
        assert.equal(result.stdout, '', key);
        if (reject) {
            assert.throws(() => lstatSync(output), { code:'ENOENT' });
            assert.equal(result.stderr.match(/\bE_[A-Z_]+\b/)?.[0], expected, result.stderr);
            return;
        }
        rmSync(input);
    }
    assert.ok(Number.isSafeInteger(expected), key);
    if (native) {
        const host = input + '-host.c';
        writeFileSync(host, '#include <stdio.h>\n#include <stdlib.h>\n#include "' + i + '.atto.c"\n' +
            '_Noreturn void atto_panic(int32_t code) { (void)code; abort(); }\n' +
            'int main(void) { printf("%lld\\n",(long long)atto_guest_main()); return 0; }\n', {flag:'wx'});
        run('cc', ['-std=gnu11', '-O2', host, '-o', input + '.exe']);
        assert.equal(run(input + '.exe', []).stdout, String(expected) + '\n', key);
        return;
    }
    let guest;
    if (js || esm) {
        const module = await import(pathToFileURL(output));
        guest = js ? module : module.instantiate({}).exports;
    } else {
        const module = new WebAssembly.Module(readFileSync(output));
        assert.deepEqual(WebAssembly.Module.imports(module), []);
        guest = new WebAssembly.Instance(module).exports;
    }
    const value = runInNewContext('main()', {main: guest.main}, {timeout: 5000});
    assert.equal(value, BigInt(expected), key);
    if (guest.panic_code) assert.equal(guest.panic_code.value, 0, key);
}

let executed = 0, rejected = 0;
try {
    for (const [i, [key, source, expected, reason]] of cases.entries()) {
        try { await verify(i, key, source, expected, reason); }
        catch (e) { console.error(profile, key); throw e; }
        if (typeof expected === 'string') rejected++;
        else executed++;
    }
    assert.deepEqual([executed, rejected], [75, 53]);
    console.log(profile, executed, 'executed guests,', rejected, 'compile-time rejections');
} finally {
    rmSync(work, {recursive:true, force:true});
}
