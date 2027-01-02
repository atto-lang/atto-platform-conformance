package dev.oreslang.parser;

import java.util.*;
import dev.oreslang.parser.StructOverloads.Slot;

/** Independent exhaustive scan for small families, then a single-process
 * index microbenchmark. The compiler's source limits are unchanged. */
public final class StructIndexCheck {
    private record Entry(int id, List<Slot> formals) {}

    private static String reference(List<Entry> family, List<String> args) {
        boolean legal = false;
        int best = -1, count = 0, winner = -1;
        each: for (var entry : family) {
            var slots = entry.formals;
            if (args.size() > slots.size()) continue;
            boolean complete = true, typed = true;
            for (int i = 0; i < slots.size(); i++) {
                String t = i < args.size() ? args.get(i) : null;
                if (t == null) {
                    if (!slots.get(i).optional()) continue each;
                    complete = false;
                } else {
                    String want = slots.get(i).type();
                    typed &= t.equals(want) || (t.equals("None") && Set.of("bool?", "int?").contains(want));
                }
            }
            legal = true;
            if (!typed) continue;
            int rank = complete ? 1 : 0;
            if (rank > best) { best = rank; count = 0; }
            if (rank == best) { count++; winner = entry.id; }
        }
        return count == 0 ? (legal ? "E_TYPE" : "E_ARITY") :
                count > 1 ? "E_AMBIGUOUS" : String.valueOf(winner);
    }

    private static int verify() {
        var index = new StructOverloads<Integer>();
        if (!index.add(List.of(new Slot("x","int",false)),1)
                || index.add(List.of(new Slot("y","int",true)),2)
                || index.position("x") != 0 || index.position("y") != -1
                || !index.add(List.of(new Slot("z","bool",false)),3)
                || index.position("x") != -2) throw new AssertionError("signature identity");
        var r = new Random(350123);
        int total = 0;
        String[] types = {"int", "bool", "int?", "bool?", "A", "B", "None", null};
        for (int iteration = 0; iteration < 64; iteration++) {
            var family = new ArrayList<Entry>();
            var unique = new HashSet<List<String>>();
            for (int id = 0; id < 32; id++) {
                int n = r.nextInt(4);
                var slots = new ArrayList<Slot>();
                for (int j = 0; j < n; j++)
                    slots.add(new Slot("x"+j,types[r.nextInt(6)],r.nextBoolean()));
                if (unique.add(slots.stream().map(Slot::type).toList())) family.add(new Entry(id,slots));
            }
            for (int order = 0; order < 2; order++) {
                Collections.reverse(family);
                index = new StructOverloads<>();
                for (var e : family) if (!index.add(e.formals,e.id)) throw new AssertionError("duplicate");
                for (int width = 0; width <= 3; width++) {
                    for (int n = 0; n < (1 << (3*width)); n++) {
                        List<String> args = new ArrayList<>();
                        for (int i = 0; i < width; i++) args.add(types[(n >> (3*i)) & 7]);
                        String want = reference(family,args);
                        var hit = index.select(args);
                        String actual = hit.code() != null ? hit.code() : String.valueOf(hit.target());
                        if (!want.equals(actual)) throw new AssertionError(args + " " + want + " " + actual);
                        total++;
                    }
                }
            }
        }
        return total;
    }

    private static void measure(int size) {
        var index = new StructOverloads<Integer>();
        var queries = new ArrayList<List<String>>();
        long start = System.nanoTime();
        for (int id = 0; id < size; id++) {
            List<Slot> slots = new ArrayList<>();
            for (int bit = 0; bit < 14; bit++)
                slots.add(new Slot("x"+bit, (id & (1<<bit)) == 0 ? "int" : "bool",false));
            slots.add(new Slot("last","int",true));
            if (!index.add(slots,id)) throw new AssertionError(id);
            queries.add(slots.stream().map(Slot::type).toList());
        }
        long built = System.nanoTime();
        final int probes = 20000;
        for (int mode = 0; mode < 2; mode++) {
            long then = System.nanoTime();
            for (int i = 0; i < probes; i++) {
                int id = (i*9973)%size;
                var query = queries.get(id);
                var hit = index.select(mode == 0 ? query : query.subList(0,14));
                if (hit.target() == null || hit.target() != id) throw new AssertionError(hit);
            }
            System.out.printf(Locale.ROOT, "%d members, build+queries %.2f ms, %s %d ns/lookup%n",
                    size, (built-start)/1e6, mode == 0 ? "exact" : "omitted", (System.nanoTime()-then)/probes);
        }
    }

    public static void main(String[] args) {
        System.out.println(verify() + " reference comparisons passed");
        for (int n : new int[]{1,10,100,1000,10000}) measure(n);
    }
}
