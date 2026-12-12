import sqlite3, tempfile
from pathlib import Path

def publish(c, expected, candidate):
    c.execute('BEGIN IMMEDIATE')
    try:
        n=c.execute('UPDATE cache SET generation=generation+1, evidence=? WHERE generation=?',(candidate,expected)).rowcount
        c.commit()
        return n == 1
    except BaseException:
        c.rollback()
        raise

with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'cache.db'
    w=sqlite3.connect(p, isolation_level=None)
    assert w.execute('PRAGMA journal_mode=WAL').fetchone()[0]=='wal'
    w.execute('CREATE TABLE cache(generation INTEGER NOT NULL, evidence TEXT NOT NULL)')
    w.execute("INSERT INTO cache VALUES(0,'initial')")
    r=sqlite3.connect(p,isolation_level=None)
    for g in range(128):
        r.execute('BEGIN')
        old=r.execute('SELECT * FROM cache').fetchone()
        assert old[0]==g
        assert publish(w,g,str(g+1))
        assert not publish(w,g,'stale')
        assert r.execute('SELECT * FROM cache').fetchone()==old
        r.commit()
        assert r.execute('SELECT * FROM cache').fetchone()==(g+1,str(g+1))
    r.close(); w.close()
    print('128 publication, stale writer and reader snapshot scenarios passed; SQLite',sqlite3.sqlite_version)
