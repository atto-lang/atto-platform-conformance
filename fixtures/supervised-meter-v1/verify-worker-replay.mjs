// Linux integration test. Deterministic guest replay with an independent SQLite output receiver.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const [runtime, mode, file] = process.argv.slice(2);
const { run, quota } = await import(pathToFileURL(resolve(runtime, 'scripts/supervised-actor/run.mjs')));
const source = readFileSync(new URL('./meter.atto', import.meta.url), 'utf8');
const identity = createHash('sha256').update(source).digest('hex');
const expected = [];
let total = 1000;
for (let i = 0; i < 64; ++i) {
  total += i % 8 ? (17 * i + 3 * i * i) % 79 : 0;
  expected.push(String(total));
}

function open(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
  return db;
}

// Every claim and output is serialized by the database. The old writer cannot
// even obtain a cached reply once the supervisor has installed a newer epoch.
function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = operation();
    db.exec('COMMIT');
    return value;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
function claim(db, prior, program = identity) {
  return transaction(db, () => {
    const row = db.prepare('SELECT * FROM owner WHERE id=1').get();
    assert.equal(row.program, program, 'program mismatch');
    assert.equal(row.version, 1);
    const entries = db.prepare('SELECT * FROM outputs ORDER BY seq').all();
    assert.ok(entries.length <= expected.length);
    for (const [i, item] of entries.entries()) {
      assert.equal(item.seq, i + 1, 'noncontiguous receipt');
      assert.equal(item.value, expected[i], 'corrupt receipt');
    }
    const changed = db.prepare('UPDATE owner SET epoch=epoch+1 WHERE id=1 AND epoch=?').run(prior);
    assert.equal(changed.changes, 1, 'stale claim');
    return { epoch: prior + 1, count: entries.length };
  });
}
function record(db, epoch, seq, value, crash = false) {
  return transaction(db, () => {
    assert.equal(db.prepare('SELECT epoch FROM owner WHERE id=1').get().epoch, epoch, 'stale writer');
    assert.equal(expected[seq - 1], value);
    const saved = db.prepare('SELECT value FROM outputs WHERE seq=?').get(seq);
    if (saved) {
      assert.equal(saved.value, value, 'replay mismatch');
      return false;
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM outputs').get().n, seq - 1);
    db.prepare('INSERT INTO outputs VALUES (?,?)').run(seq, value);
    if (crash) process.kill(process.pid, 'SIGKILL');
    return true;
  });
}

// Track actual object identities as well as the gate's aggregate usage.
function audit() {
  const gate = quota(1);
  let owner, init, receive, retired = false, releases = 0, finishes = 0;
  const busy = [8n, 1n, 15n, 1n], zero = [0n, 0n, 0n, 0n];
  return {
    reserve(charge) {
      const permit = gate.reserve(charge);
      assert.equal(owner, undefined);
      owner = permit;
      retired = false;
      assert.deepEqual(gate.usage, busy);
      return owner;
    },
    beginInit(p) {
      assert.equal(p, owner);
      assert.equal(init, undefined);
      return init = gate.beginInit(p);
    },
    completeInit(ticket, ok) {
      assert.equal(ticket, init);
      init = undefined;
      return gate.completeInit(ticket, ok);
    },
    tryEnterReceive(p) {
      assert.equal(p, owner);
      assert.equal(receive, undefined);
      assert.equal(init, undefined);
      return receive = gate.tryEnterReceive(p);
    },
    finishReceive(ticket) {
      assert.equal(ticket, receive);
      gate.finishReceive(ticket);
      receive = undefined;
      ++finishes;
    },
    retire(p) {
      assert.equal(p, owner);
      assert.equal(retired, false);
      gate.retire(p);
      retired = true;
    },
    releaseAfterQuiescence(p) {
      assert.equal(p, owner);
      assert.ok(retired && !init && !receive);
      gate.releaseAfterQuiescence(p);
      owner = undefined;
      ++releases;
      assert.deepEqual(gate.usage, zero);
    },
    held() {
      assert.ok(receive && owner && !retired);
      assert.deepEqual(gate.usage, busy);
    },
    drained(turns, actors) {
      assert.equal(finishes, turns);
      assert.equal(releases, actors);
      assert.ok(!owner && !receive && !init);
      assert.deepEqual(gate.usage, zero);
    }
  };
}

if (mode === 'before' || mode === 'after') {
  // A separate process dies with its Worker. No graceful shutdown path runs.
  const db = open(file);
  const { epoch } = claim(db, 0);
  let seq = 0;
  await run(source, value => {
    ++seq;
    assert.ok(record(db, epoch, seq, value, mode === 'before' && seq === 33));
    if (mode === 'after' && seq === 32) process.kill(process.pid, 'SIGKILL');
  }, () => {}, quota(1));
  assert.fail('missed crash cut');
} else {
  assert.equal(mode, undefined);
  const dir = mkdtempSync(join(tmpdir(), 'atto-meter-'));
  try {
    for (const cut of ['before', 'after']) {
      const path = join(dir, cut + '.db');
      const seed = open(path);
      seed.exec('CREATE TABLE owner(id INTEGER PRIMARY KEY, version INTEGER, program TEXT, epoch INTEGER);' +
                'CREATE TABLE outputs(seq INTEGER PRIMARY KEY, value TEXT NOT NULL)');
      seed.prepare('INSERT INTO owner VALUES (1,1,?,0)').run(identity);
      seed.close();
      const child = spawnSync(process.execPath, [process.argv[1], runtime, cut, path], { timeout: 30000 });
      if (child.error) throw child.error;
      assert.equal(child.signal, 'SIGKILL', String(child.stderr));
      const db = open(path);
      const stale = open(path);
      try {
        assert.throws(() => claim(db, 1, 'different'), /program mismatch/);
        const second = claim(db, 1);
        assert.deepEqual(second, { epoch: 2, count: 32 });
        assert.throws(() => claim(stale, 1), /stale claim/);
        assert.throws(() => record(stale, 1, 33, expected[32]), /stale writer/);
        const gate = audit(), cancel = new AbortController(), trace = [];
        let seq = 0, fresh = 0;
        await assert.rejects(run(source, async value => {
          gate.held();
          if (record(db, second.epoch, ++seq, value)) ++fresh;
          if (seq === 40) {
            await assert.rejects(run(source, assert.fail, assert.fail, gate), /E_SPAWN_QUOTA/);
            cancel.abort(Error('meter cancelled'));
            await new Promise(resolve => setImmediate(resolve));
            gate.held();
          }
        }, e => trace.push(e), gate, cancel.signal), /meter cancelled/);
        assert.equal(seq, 40);
        assert.equal(fresh, 8);
        assert.deepEqual(trace, ['ready Serial', ...Array(40).fill(['sent','output']).flat()]);
        gate.drained(40, 1);
        const third = claim(db, 2);
        assert.deepEqual(third, { epoch: 3, count: 40 });
        seq = fresh = 0;
        trace.length = 0;
        await run(source, value => {
          gate.held();
          if (record(db, third.epoch, ++seq, value)) ++fresh;
        }, e => trace.push(e), gate);
        assert.equal(fresh, 24);
        assert.deepEqual(trace, ['ready Serial', ...Array(64).fill(['sent','output']).flat(), 'done']);
        gate.drained(104, 2);
        assert.deepEqual(db.prepare('SELECT value FROM outputs ORDER BY seq').all().map(x => x.value), expected);
        db.exec("UPDATE outputs SET value='wrong' WHERE seq=9");
        assert.throws(() => claim(db, 3), /corrupt receipt/);
        assert.equal(db.prepare('SELECT epoch FROM owner').get().epoch, 3);
        console.log('PASS', cut, 'committed=32 cancelled=40 denied=1 outputs=64 final=2997 retired=104 releases=2');
      } finally {
        db.close();
        stale.close();
      }
    }
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
}
