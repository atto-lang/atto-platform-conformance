"""Check 25 file-based class programs through the hosted Java or Graal launcher."""
from pathlib import Path
import json, os, subprocess, tempfile
fixture = Path(__file__).resolve().parents[2] / 'contracts/constructor-field-lifecycle-v1.json'
items = json.loads(fixture.read_text(encoding='utf-8'))['cases']
with tempfile.TemporaryDirectory() as tmp:
    if len(items) != 25 or len({t['id'] for t in items}) != 25:
        raise ValueError('missing or duplicate class tests')
    ok=0
    for i, t in enumerate(items):
        p = Path(tmp) / f'guest{i}.atto'
        p.write_text(t['source'], encoding='utf-8')
        out=subprocess.run(['java','--enable-native-access=ALL-UNNAMED','-cp',os.environ['CP'],'dev.oreslang.launcher.OresMain',str(p)],text=True,capture_output=True,timeout=45)
        if t['kind']=='execute':
            passed=out.returncode==t['expected'] and not out.stdout
        else:
            passed=out.returncode==1 and any(msg in out.stderr for msg in {
                'second-assignment':['at most once','more than once'],
                'read-before-initialization':['read before'],
                'incomplete-initialization':['did not initialize','must initialize','without initializing','must be assigned directly in a constructor statement'],
                'assignment-not-provably-once':['single-execution proof','loop body'],
            }[t['category']])
        if passed: ok+=1
        else: print('FAILED', t['id'],out.returncode,out.stderr[-360:])
    print('Class lifecycle',ok,'of',len(items))
    if ok != 25:
        raise SystemExit(1)
