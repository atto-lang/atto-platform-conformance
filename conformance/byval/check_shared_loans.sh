#!/bin/sh
# Usage: sh check_shared_loans.sh /path/to/oreslang-llvmc /path/to/atto-source.java
# Requires JDK 25, clang and Python 3 on Linux x86-64.
set -eu
cli=${1:?native compiler required}
java_repo=$(realpath "${2:?Java source checkout required}")
source_file=$(dirname "$0")/shared_loans.atto
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src"
ln -s "$java_repo/src/main/java/dev" "$tmp/src/dev"
cat > "$tmp/Compile.java" <<'JAVA'
import dev.oreslang.parser.ByvalPairSource;
import java.nio.file.*;
public class Compile {
    public static void main(String[] args) throws Exception {
        String input = Files.readString(Path.of(args[0]));
        try {
            String code = ByvalPairSource.compile(input);
            Files.writeString(Path.of(args[1]), code);
        } catch (IllegalArgumentException failure) {
            if (!failure.getMessage().contains("E_BYVAL_")) throw failure;
            System.err.println(failure.getMessage());
            System.exit(2);
        }
    }
}
JAVA
javac -proc:none -sourcepath "$tmp/src" -d "$tmp" "$tmp/Compile.java"
"$cli" --target=x86_64-unknown-linux-gnu "$source_file" > "$tmp/shared.ll"
java -cp "$tmp" Compile "$source_file" "$tmp/AttoPair.java"
reject() {
    expected=$1
    sed "$2" "$source_file" > "$tmp/bad.atto"
    if cmp -s "$source_file" "$tmp/bad.atto"; then exit 1; fi
    native=0
    jvm=0
    "$cli" "$tmp/bad.atto" > "$tmp/bad.ll" 2> "$tmp/llvm.err" || native=$?
    java -cp "$tmp" Compile "$tmp/bad.atto" "$tmp/Bad.java" 2> "$tmp/java.err" || jvm=$?
    test "$native" = 1
    test "$jvm" = 2
    test ! -s "$tmp/bad.ll"
    test ! -e "$tmp/Bad.java"
    grep -q "$expected" "$tmp/llvm.err"
    grep -q "$expected" "$tmp/java.err"
}
for op in 'take! p' 'mut p' 'share! p' 'absent'; do
    reject E_BYVAL_ORIGIN "s/pick(1, p, p)/pick(1, p, $op)/"
done
reject E_BYVAL_ORIGIN 's/return pick(flag, borrow! q, p)/return pick(flag, take! q, p)/'
reject E_BYVAL_ORIGIN 's/+ read_x(q)/+ read_x(absent)/'
reject E_BYVAL_ORIGIN 's/+ q.y + read_x/+ absent.y + read_x/'
reject E_BYVAL_CALLEE 's/return add(p.x, p.y)/return relay(flag, p, q)/'
reject E_BYVAL_CALLEE 's/return n \* n/return square(n)/'
reject E_BYVAL_CALLEE 's/return distance_squared(p)/return missing(p)/'
reject E_BYVAL_CALLEE 's/fnc calculate(Point p)/fnc calculate(Point distance_squared)/;s/return distance_squared(p)/return distance_squared(distance_squared)/'
reject E_BYVAL_CALLEE '$a fnc a1(u64 n): u64 { return a2(n); } fnc a2(u64 n): u64 { return a3(n); } fnc a3(u64 n): u64 { return a1(n); }'
# Keep successful values in u64 range. Include the full signed boundary and
# a flag with identical low 32 bits to one. Predict using unbounded integers.
python3 - "$tmp" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
with (root / "inputs").open("w") as inputs, (root / "expected").open("w") as expected:
    for i in range(256):
        x, y = i * 65537, (255 - i) * 17
        a, b = (1 << 63) + i, i * 7
        for flag in (0, 1, (1 << 32) + 1, (1 << 64) - 1):
            print(flag, x, y, a, b, file=inputs)
            print((a+b if flag == 1 else x+y) + x*x, x+2*y, x*x+y*y, 2*x+5*y,
                  x+y if flag == 1 else a+b, a+2*b+(b if flag == 1 else y), file=expected)
PY
cat > "$tmp/peer.c" <<'C'
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
typedef uint64_t U;
typedef struct { U x,y; } Point;
extern U atto_pair_relay(U,Point,Point);
extern U atto_pair_reverse(U,Point,Point);
extern U atto_pair_mixed(U,Point,Point);
extern U atto_pair_alias_read(Point);
extern U atto_pair_calculate(Point);
extern U atto_pair_weighted(U,Point);
int main(void) {
    U flag;
    Point p,q;
    while (scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64,
                 &flag,&p.x,&p.y,&q.x,&q.y)==5)
        printf("%" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n",
               atto_pair_relay(flag,p,q),atto_pair_alias_read(p),
               atto_pair_calculate(p),atto_pair_weighted(5,p),
               atto_pair_reverse(flag,p,q),atto_pair_mixed(flag,p,q));
    return !feof(stdin);
}
C
cat > "$tmp/Peer.java" <<'JAVA'
import java.io.*;
public class Peer {
    public static void main(String[] args) throws Exception {
        var reader = new BufferedReader(new InputStreamReader(System.in));
        for (String line; (line = reader.readLine()) != null;) {
            long[] v = java.util.Arrays.stream(line.split(" ")).mapToLong(Long::parseUnsignedLong).toArray();
            long x = v[1], y = v[2];
            System.out.println(Long.toUnsignedString(AttoPair.atto_pair_relay(v[0],x,y,v[3],v[4])) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_alias_read(x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_calculate(x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_weighted(5,x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_reverse(v[0],x,y,v[3],v[4])) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_mixed(v[0],x,y,v[3],v[4])));
        }
    }
}
JAVA
javac -proc:none -d "$tmp" "$tmp/AttoPair.java" "$tmp/Peer.java"
for opt in 0 2; do
    clang -O"$opt" -fno-lto "$tmp/shared.ll" "$tmp/peer.c" -o "$tmp/peer"
    "$tmp/peer" < "$tmp/inputs" > "$tmp/native"
    cmp "$tmp/expected" "$tmp/native"
done
java -Xint -cp "$tmp" Peer < "$tmp/inputs" > "$tmp/jvm"
cmp "$tmp/expected" "$tmp/jvm"
java -cp "$tmp" Peer < "$tmp/inputs" > "$tmp/jit"
cmp "$tmp/expected" "$tmp/jit"
echo "PASS LLVM and JVM: 1024 vectors x 6 results per execution mode, 12 rejected calls per compiler"
