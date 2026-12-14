import pathlib, subprocess
source=pathlib.Path(__file__).with_name("pool-allocation-rollback-induction-v1.smt2").read_text()
def run(s):
    r=subprocess.run(["z3","-in","-smt2"],input=s,text=True,capture_output=True,timeout=30,check=True)
    assert not r.stderr,r.stderr
    a=r.stdout.splitlines()
    assert len(a)==11 and all(x in ("sat","unsat") for x in a),a
    return a
assert run(source)==["unsat"]*7+["sat"]*4
for old,new,index in [
    ("(and (= action 2) (= held requested))","(= action 2)",5),
    ("(ite abort held 0)","0",3),
    ("(or abort publish)","publish",3),
    ("(ite publish (+ pool_count 1) pool_count)","(+ pool_count 1)",6),
]:
    assert source.count(old)==1,old
    assert run(source.replace(old,new))[index]=="sat",index
    print("ROLLBACK_MUTANT_DETECTED",index)
print("POOL_ROLLBACK_MODEL_PASS 7 UNSAT 4 SAT 4 MUTANTS ABSTRACT_ONLY")
