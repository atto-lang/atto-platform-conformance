package dev.oreslang.runtime;

import dev.oreslang.compiler.ActorProgramAotCompiler;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

final class SharedLedgerTest {
    @Test @Timeout(60) @SuppressWarnings("unchecked")
    void runLedger(@TempDir Path work) throws Exception {
        Path source = Files.copy(Path.of("ledger.atto"), work.resolve("ledger.atto"));
        Path classes = work.resolve("classes");
        var image = ActorProgramAotCompiler.compile(source, Map.of(), classes);
        Files.delete(source);
        image.javaSources().values().forEach(code -> {
            assertFalse(code.contains("dev.oreslang.nodes"));
            assertFalse(code.contains("org.graalvm.polyglot"));
        });
        var out = new ByteArrayOutputStream();
        var err = new ByteArrayOutputStream();
        try (var loader = new URLClassLoader(new URL[]{classes.toUri().toURL()}, getClass().getClassLoader())) {
            var entry = loader.loadClass(image.binaryName());
            assertSame(loader, entry.getClassLoader());
            var workers = (List<CompiledActorGuest.ActorDescriptor>) entry.getMethod("actors").invoke(null);
            var start = entry.getMethod("start", CompiledActorGuest.class);
            int status = CompiledActorGuest.run(new String[0], workers,
                    host -> (CompiledFrame) start.invoke(null, host),
                    new PrintStream(out, true, UTF_8), new PrintStream(err, true, UTF_8));
            assertEquals(0, status, err.toString(UTF_8));
        }
        assertEquals(List.of("10", "30"), out.toString(UTF_8).lines().toList());
        assertEquals(List.of("actor Ledger restarted after a failure: ready",
                "actor Ledger restarted after a failure: timer"), err.toString(UTF_8).lines().toList());
    }
}
