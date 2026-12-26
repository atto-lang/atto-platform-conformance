"""Run with python verify.py on Linux x86_64 (GCC, Node, pip install ziglang==0.17.1 unicorn pyelftools z3-solver)."""
import ctypes
import itertools
import json
import platform
from pathlib import Path
import random
import subprocess
import sys
import tempfile

from elftools.elf.elffile import ELFFile
import unicorn as u
from unicorn import arm_const as arm, arm64_const as aa, x86_const as x86
import z3 as z

SOURCE = Path(__file__).with_name("checked.c").resolve()
MASK = 2**32 - 1


def prove(mode):
    sub = mode & 1
    signed = bool(mode & 2)
    a, b, c, d = z.BitVecs("a b c d", 32)
    lo = a - c if sub else a + c
    carry = z.If(z.ULT(a, c) if sub else z.ULT(lo, a), z.BitVecVal(1, 32), 0)
    mid = b - d if sub else b + d
    hi = mid - carry if sub else mid + carry
    if signed:
        signs = b ^ d if sub else ~(b ^ d)
        overflow = (signs & (hi ^ b)) < 0
    elif sub:
        overflow = z.Or(z.ULT(b, d), z.ULT(mid, carry))
    else:
        overflow = z.Or(z.ULT(mid, b), z.ULT(hi, mid))
    extend = z.SignExt if signed else z.ZeroExt
    left, right = [extend(1, v) for v in (z.Concat(b, a), z.Concat(d, c))]
    exact = left - right if sub else left + right
    bits = z.Extract(63, 0, exact)
    solver = z.Solver()
    solver.add(z.Or(z.Concat(hi, lo) != bits, overflow != (extend(1, bits) != exact)))
    if solver.check() != z.unsat:
        raise RuntimeError(f"unproven mode {mode}")


def vectors():
    rng = random.Random(1234)
    edges = sorted({(v + dx) % 2**64 for v in (0, 2**31, 2**32, 2**63, 2**64-2**32)
                    for dx in (-1, 0, 1)})
    for mode in range(4):
        prove(mode)
        lower = -2**63 if mode & 2 else 0
        pairs = ((rng.getrandbits(64), rng.getrandbits(64)) for _ in range(2048))
        for a, b in itertools.chain(itertools.product(edges, repeat=2), pairs):
            x, y = [(n - lower) % 2**64 + lower for n in (a, b)]
            result = x - y if mode & 1 else x + y
            error = int(not lower <= result < lower + 2**64)
            out = (123, 456) if error else (result & MASK, result >> 32 & MASK)
            yield (a & MASK, a >> 32, b & MASK, b >> 32, mode, error, *out)


def emulate(binary, target):
    arch, mode, sp, lr, ret, pc = {
        "thumb": (u.UC_ARCH_ARM, u.UC_MODE_THUMB | u.UC_MODE_MCLASS,
                  arm.UC_ARM_REG_SP, arm.UC_ARM_REG_LR, arm.UC_ARM_REG_R0, arm.UC_ARM_REG_PC),
        "aarch64": (u.UC_ARCH_ARM64, 0, aa.UC_ARM64_REG_SP, aa.UC_ARM64_REG_LR,
                    aa.UC_ARM64_REG_X0, aa.UC_ARM64_REG_PC),
        "x86": (u.UC_ARCH_X86, u.UC_MODE_32, x86.UC_X86_REG_ESP, None,
                x86.UC_X86_REG_EAX, x86.UC_X86_REG_EIP),
    }[target]
    cpu = u.Uc(arch, mode)
    stop = 0xf00000
    cpu.mem_map(0x10000, 0xff0000)
    with binary.open("rb") as file:
        elf = ELFFile(file)
        for seg in elf.iter_segments():
            if seg["p_type"] == "PT_LOAD":
                cpu.mem_write(seg["p_vaddr"], seg.data())
        if lr is None:
            cpu.mem_write(stop - 4, stop.to_bytes(4, "little"))
            cpu.reg_write(sp, stop - 4)
        else:
            cpu.reg_write(sp, stop)
            cpu.reg_write(lr, stop | int(target == "thumb"))
        cpu.emu_start(elf.header.e_entry, stop, count=10000000)
    if cpu.reg_read(pc) != stop or cpu.reg_read(ret):
        raise RuntimeError((target, cpu.reg_read(pc), cpu.reg_read(ret)))


def run(tmp):
    if platform.machine() != "x86_64":
        raise RuntimeError("native reference requires Linux AMD64")
    if len(sys.argv) == 2:
        profile = json.loads(Path(sys.argv[1]).read_text())
        targets = profile["targets"]
        expected = {"amd64-linux": (64, "unqualified"),
                    "thumb-freestanding-eabi": (32, "require_fallback_or_reject"),
                    "aarch64-freestanding-none": (64, "unqualified"),
                    "x86-freestanding-none": (32, "unqualified"),
                    "wasm32-freestanding": (32, "no_shared_memory")}
        if (profile["schema"] != "portable64-v1" or profile["guest"] != "NOT_EXECUTED"
                or len(targets) != len(expected)
                or {t["id"]: (t["pointer_bits"], t["atomic64"]) for t in targets} != expected
                or next(t for t in targets if t["id"].startswith("thumb"))["cpu"] != "cortex_m4"
                or profile["reference"] != dict(endian="little", integer_bits=64, limb_bits=32,
                                                 operations=["add", "sub"], signedness=["unsigned", "signed"])):
            raise ValueError("incompatible portability profile")
    elif len(sys.argv) != 1:
        raise ValueError("expected at most one profile path")
    rows = list(vectors())
    print("4 SMT models proven,", len(rows), "cases per target")
    (tmp / "vectors.h").write_text("static const word cases[][8]={\n" + "".join(
        "{" + ",".join(map(str, row)) + "},\n" for row in rows) + "};\n")
    flags = ["-O2", "-I", str(tmp), str(SOURCE), "-o"]
    lib = tmp / "native.so"
    subprocess.check_call(["gcc", "-shared", "-fPIC", "-DADDRESS_BITS=64",
                           "-fsanitize=undefined", "-fno-sanitize-recover=all", *flags, lib])
    failure = ctypes.CDLL(str(lib)).run()
    if failure:
        raise RuntimeError(f"native vector {failure}")
    print("native GCC passed")
    for triple, width in [("thumb-freestanding-eabi", 32), ("aarch64-freestanding-none", 64),
                          ("x86-freestanding-none", 32), ("wasm32-freestanding", 32)]:
        arch = triple.split("-")[0]
        wasm = arch == "wasm32"
        binary = tmp / (arch + (".wasm" if wasm else ".elf"))
        options = ["-Wl,--no-entry", "-Wl,--export=run"] if wasm else ["-Wl,-e,run", "-Wl,--image-base=0x10000"]
        if arch == "thumb":
            options.append("-mcpu=cortex_m4")
        subprocess.check_call([sys.executable, "-m", "ziglang", "cc", "-target", triple,
                               "-ffreestanding", "-nostdlib", "-fno-stack-protector",
                               f"-DADDRESS_BITS={width}", *options, *flags, binary])
        if wasm:
            subprocess.check_call(["node", "-e", """
                const mod = new WebAssembly.Module(require('fs').readFileSync(process.argv[1]));
                const failure = new WebAssembly.Instance(mod).exports.run();
                if (failure !== 0) throw Error('vector ' + failure);
            """, binary])
        else:
            emulate(binary, arch)
        print(triple, "passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(Path(directory))
