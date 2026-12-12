import sqlite3, tempfile, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'cache.db'
    with sqlite3.connect(p) as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('CREATE TABLE cache(id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL, evidence TEXT NOT NULL)')
        c.execute("INSERT INTO cache VALUES(1,0,'initial')")
    for g in range(64):
        barrier=threading.Barrier(4)
        def writer(i):
            with sqlite3.connect(p,timeout=10) as c:
                barrier.wait(timeout=10)
                c.execute('BEGIN IMMEDIATE')
                return c.execute('UPDATE cache SET generation=generation+1,evidence=? WHERE id=1 AND generation=?',(str(i),g)).rowcount
        with ThreadPoolExecutor(max_workers=4) as pool:
            outcomes=list(pool.map(writer,range(4)))
        assert sum(outcomes)==1
        with sqlite3.connect(p) as c:
            assert c.execute('SELECT generation,evidence FROM cache').fetchone()==(g+1,str(outcomes.index(1)))
    print('64 races; 64 winners; 192 stale writers; SQLite',sqlite3.sqlite_version)
