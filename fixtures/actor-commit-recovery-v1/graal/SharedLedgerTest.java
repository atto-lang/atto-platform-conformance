package dev.oreslang.runtime;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.assertEquals;

final class SharedLedgerTest {
    @Test @Timeout(60)
    void runLedger() throws Exception {
        var out = new ByteArrayOutputStream();
        var err = new ByteArrayOutputStream();
        var run = LinkedProgramRunner.runWithInput(Path.of("ledger.atto").toAbsolutePath(),
                IsolatePolicy.developer(), RuntimePermissions.denyAll(), PermissionCheckMode.RUNTIME,
                ExecutionProfile.serverJit(), Set.of(), Map.of(),
                new ByteArrayInputStream(new byte[0]), out, err);
        assertEquals(0, run.exitStatus(), err.toString(UTF_8));
        assertEquals(List.of("10", "30"), out.toString(UTF_8).lines().toList());
        // The VM can also report engine diagnostics to this stream.
        var reports = err.toString(UTF_8).lines().filter(s -> s.startsWith("actor ")).toList();
        assertEquals(List.of("actor Ledger restarted after a failure: ready",
                "actor Ledger restarted after a failure: timer"), reports);
    }
}
