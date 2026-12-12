import sqlite3,tempfile,subprocess,sys,os
with tempfile.TemporaryDirectory() as d:
 p=d+'/cache.db'; c=sqlite3.connect(p); c.execute('create table cache(generation integer primary key, evidence text not null)'); c.execute("insert into cache values(0,'old')"); c.commit(); c.close()
 for stage in range(3):
  code='import sqlite3,os,sys\nc=sqlite3.connect(sys.argv[1]); c.execute("begin immediate")\n'+('c.execute("update cache set generation=1,evidence=\'new\'")\n' if stage>=1 else '')+('c.commit()\n' if stage==2 else '')+'os._exit(0)'
  subprocess.run([sys.executable,'-c',code,p],check=True)
  c=sqlite3.connect(p); assert c.execute('select * from cache').fetchall()==([(1,'new')] if stage==2 else [(0,'old')]); c.close()
 print('3/3 process interruption checkpoints passed',sqlite3.sqlite_version)
