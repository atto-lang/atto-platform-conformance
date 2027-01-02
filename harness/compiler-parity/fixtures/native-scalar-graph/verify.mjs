// Independent SC-01 producer check for the fixture, never an artifact authority.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const read = name => readFileSync(join(dir, name));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = fields => digest(JSON.stringify(fields));
const expectAbi = 'atto-sc01-v3:baseline:checked-i64-by-value:sync:nonblocking:noheap:may-trap';
const { schema, units } = JSON.parse(read('receipt.json'));
assert.equal(schema, 'atto-scalar-build-v1');
assert.equal(Object.keys(units).length, 5);
for (const [id, row] of Object.entries(units)) {
    if (id === 'app') {
        assert.equal(digest(read('app.o')), row.object_sha256);
        continue;
    }
    const { pin } = row;
    assert.match(pin, /^[a-f0-9]{64}$/);
    const bytes = read(`${pin}.contract.json`).toString('utf8');
    const data = JSON.parse(bytes);
    const { abi, target, provider, package: pkg, module, requires = [], exports } = data.native;
    assert.equal(abi, expectAbi);
    assert.equal(id, [provider, pkg, module].join(':'));
    assert.deepEqual(requires, row.requires);
    const legacy = { abi, target, provider, package: pkg, module,
        ...(requires.length ? {requires} : {}), exports };
    const object = digest(read(`dep-${pin}.o`));
    assert.equal(object, row.object_sha256);
    assert.equal(pin, digest(`atto-native-pair-v1:${fingerprint(legacy)}:${object}`));

    const prefix = '__atto_sc01_v3_' + digest([abi, target, provider, pkg, module].join('|'));
    const semantics = {}, linkage = {};
    for (const [name, arity] of exports) {
        const args = type => Array(arity).fill(type);
        const contract = {parameters: args('checked-i64-by-value'), result: 'checked-i64-by-value',
            execution: 'synchronous', blocking: false, heap: false, may_trap: true, borrows: false, callbacks: false};
        const semantic_sha256 = fingerprint(['atto-scalar-semantic-v1', provider, pkg, module, name, contract]);
        const symbol = '__atto_sc01_v3_' + digest([prefix, name, arity].join('|')) + '_' + name;
        const abi_sha256 = fingerprint(['atto-scalar-link-v1', target, abi, symbol]);
        assert.deepEqual(row.declarations.exports[name], {symbol, semantic_sha256, abi_sha256, contract});
        semantics[name] = {kind: 'fnc', parameters: args('int'), result: 'int',
            ownership: {parameters: args('value'), result: 'value'}, lifetimes: [], callbacks: [], generics: [],
            effects: {execution: 'synchronous', blocking: false, heap: false, may_trap: true}, semantic_sha256};
        linkage[name] = {symbol, parameters: args('i64'), result: 'i64', abi_sha256};
    }
    const expected = {format:'atto-native-contract-v4', profile:'sc01-declared-checked-i64',
        native:legacy, semantics, linkage:{convention:'target-default', cpu:'baseline', exports:linkage}};
    const canonical = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(k => [k,value[k]])) : value;
    assert.equal(bytes, JSON.stringify(expected, canonical));
}
