#!/usr/bin/env python3
"""Execute the portable SMT-LIB witness using installed libz3, without a Python binding."""
import ctypes as C
import ctypes.util
import pathlib
import sys
lib = C.CDLL(ctypes.util.find_library('z3') or 'libz3.so.4')
lib.Z3_mk_config.restype = C.c_void_p
lib.Z3_mk_context.argtypes = [C.c_void_p]
lib.Z3_mk_context.restype = C.c_void_p
lib.Z3_del_config.argtypes = [C.c_void_p]
lib.Z3_del_context.argtypes = [C.c_void_p]
lib.Z3_eval_smtlib2_string.argtypes = [C.c_void_p, C.c_char_p]
lib.Z3_eval_smtlib2_string.restype = C.c_char_p
lib.Z3_get_full_version.restype = C.c_char_p
cfg = lib.Z3_mk_config()
ctx = lib.Z3_mk_context(cfg)
lib.Z3_del_config(cfg)
path = pathlib.Path(__file__).with_name('ensemble-settlement-induction.smt2')
try:
    raw = lib.Z3_eval_smtlib2_string(ctx, path.read_bytes()).decode()
finally:
    lib.Z3_del_context(ctx)
actual = raw.split()
expected = ['unsat']*6 + ['sat']*3 + ['unsat']*3 + ['sat']*4
print('Z3:', lib.Z3_get_full_version().decode())
for i, (got, want) in enumerate(zip(actual, expected), 1):
    print(f'{i:02d} {got.upper()} (expected {want.upper()})')
if actual != expected:
    print('FAIL:', raw, file=sys.stderr)
    sys.exit(1)
print('PASS: 9 safety obligations, 6 mutant counterexamples, 1 reachable old-receipt case')
