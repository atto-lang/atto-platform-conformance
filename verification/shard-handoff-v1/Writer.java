import dev.oreslang.runtime.DurableActorStore.*;
import dev.oreslang.runtime.SqliteDurableActorStore;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

// No guest code. Only production store operations cross the process boundary.
public final class Writer {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    private static void fenced(Runnable attempt) {
        try { attempt.run(); }
        catch (IllegalStateException rejected) {
            check(rejected.getMessage().contains("no longer owns"));
            return;
        }
        throw new AssertionError("obsolete owner wrote after handoff");
    }
    private static Snapshot state(int n) {
        return new Snapshot(0, 0, "meter", n, new byte[]{(byte)n});
    }
    private static Outbound output(String id, int n) {
        return new Outbound(id, id, new byte[]{(byte)n});
    }
    private static void waitForSupervisor(String phase) throws Exception {
        System.out.println(phase);
        check(System.in.read() == '!');
    }
    public static void main(String[] args) throws Exception {
        var key = new Address("tenant", "domain", "meter", "k");
        var lease = Duration.ofMinutes(3);
        try (var db = SqliteDurableActorStore.open(Path.of(args[0]))) {
            switch (args[1]) {
                case "start" -> {
                    var a = db.share("tenant", "domain", "meter", "A", 1, lease, List.of()).claims().getFirst();
                    check(db.bootstrap(key, state(0)));
                    var old = db.activate(key, a);
                    check(db.enqueue(key, new Inbound("x", new byte[]{1})));
                    check(db.enqueue(key, new Inbound("y", new byte[]{2})));
                    db.commitTurn(new Turn(key, old.epoch(), 0, "x", state(1), List.of(output("x/0", 1))));
                    waitForSupervisor("live");
                    fenced(() -> db.commitTurn(new Turn(key, old.epoch(), 1, "y", state(2), List.of())));
                    fenced(() -> db.acknowledge(key, old.epoch(), "x/0", "late"));
                }
                case "move" -> {
                    db.leave("tenant", "domain", "meter", "A");
                    var b = db.share("tenant", "domain", "meter", "B", 1, lease, List.of()).claims().getFirst();
                    check(b.epoch() == 2);
                }
                case "commit" -> {
                    var b = db.share("tenant", "domain", "meter", "B", 1, lease, List.of()).claims().getFirst();
                    var next = db.activate(key, b);
                    check(next.epoch() == 2 && next.snapshot().stateVersion() == 1);
                    check(next.snapshot().encodedState()[0] == 1 && next.inbox().size() == 1);
                    check(next.inbox().getFirst().deliveryId().equals("y") && next.inbox().getFirst().payload()[0] == 2);
                    check(next.pendingOutbox().size() == 1 && next.pendingOutbox().getFirst().intentId().equals("x/0"));
                    check(db.acknowledge(key, next.epoch(), "x/0", "done"));
                    db.commitTurn(new Turn(key, next.epoch(), 1, "y", state(2), List.of(output("y/0", 2))));
                    waitForSupervisor("committed");
                    throw new AssertionError("expected SIGKILL");
                }
                case "recover" -> {
                    db.leave("tenant", "domain", "meter", "B");
                    var c = db.share("tenant", "domain", "meter", "C", 1, lease, List.of()).claims().getFirst();
                    var restored = db.activate(key, c);
                    check(restored.epoch() == 3 && restored.snapshot().stateVersion() == 2);
                    check(restored.snapshot().encodedState()[0] == 2 && restored.inbox().isEmpty());
                    check(restored.pendingOutbox().size() == 1 && restored.pendingOutbox().getFirst().intentId().equals("y/0"));
                    check(restored.pendingOutbox().getFirst().payload()[0] == 2);
                    check(db.acknowledge(key, restored.epoch(), "y/0", "done"));
                    check(db.activate(key, c).pendingOutbox().isEmpty());
                }
                default -> throw new IllegalArgumentException();
            }
        }
    }
}
