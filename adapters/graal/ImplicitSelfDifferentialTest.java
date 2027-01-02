package dev.oreslang;

import dev.oreslang.parser.Parser;
import dev.oreslang.types.TypeChecker;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Source;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import static org.junit.jupiter.api.Assertions.*;

/** Graal hosted execution. These checks do not certify direct AOT or JIT compilation. */
final class ImplicitSelfDifferentialTest {
    private static final Map<String, String> executions = new ConcurrentHashMap<>();

    @AfterAll
    static void recordMode() throws Exception {
        String report = System.getProperty("dispatch.mode.report");
        if (report == null) return;
        assertEquals(13, executions.size(), "missing executed receiver programs");
        assertEquals(1L, executions.values().stream().distinct().count(), "mixed runtime modes");
        Files.writeString(Path.of(report), executions.values().iterator().next());
    }

    private static String read(String name) throws Exception {
        return Files.readString(Path.of(System.getProperty("dispatch.corpus"), name + ".atto"));
    }

    private static void execute(String name, int expected) throws Exception {
        String text = read(name);
        TypeChecker.check(Parser.parse(text));
        Source source = Source.newBuilder(OresLanguage.ID, text, name + ".atto")
                .mimeType(OresLanguage.MIME_TYPE).build();
        try (Context context = Context.newBuilder(OresLanguage.ID).allowAllAccess(false).build()) {
            assertEquals(expected, context.eval(source).asInt(), name);
            // Check the engine that executed the program. An available optimizer
            // does not imply that any particular method was compiled.
            boolean optimizing = context.getEngine().getOptions().get("engine.CompileImmediately") != null;
            assertNull(executions.putIfAbsent(name, optimizing
                    ? "jvm-truffle-optimizing-runtime" : "jvm-truffle-interpreter-only"), name);
        }
    }

    private static void reject(String name, String reason) throws Exception {
        var program = Parser.parse(read(name));
        var error = assertThrows(IllegalArgumentException.class, () -> TypeChecker.check(program));
        assertTrue(error.getMessage().contains(reason), error::getMessage);
    }

    private static void execute(String name) throws Exception { execute(name, 42); }

    @Test void inheritedWriters() throws Exception { execute("../interface-receiver-v1/inherited-writers"); }
    @Test void independentObjects() throws Exception { execute("../mutable-receiver-v1/two-instances", 85); }
    @Test void independentFields() throws Exception { execute("../mutable-receiver-v1/two-fields", 51); }
    @Test void inferredWriter() throws Exception { execute("../mutable-receiver-v1/inferred"); }
    @Test void namedWriter() throws Exception { execute("../mutable-receiver-v1/named"); }
    @Test void inferredImmutable() throws Exception {
        reject("../mutable-receiver-v1/inferred-immutable", "E_MUTABILITY");
    }
    @Test void readonlyPromise() throws Exception {
        reject("../mutable-receiver-v1/readonly-promise", "E_MUTABILITY");
    }

    @Test void twoWrites() throws Exception { execute("../mutable-receiver-v1/updates"); }
    @Test void threeWrites() throws Exception { execute("../mutable-receiver-v1/chain", 51); }
    @Test void immutableReceiver() throws Exception {
        reject("../mutable-receiver-v1/immutable", "E_MUTABILITY");
    }
    @Test void privateWriter() throws Exception {
        reject("../mutable-receiver-v1/hidden", "private method 'Counter.bump'");
    }
    @Test void writerArity() throws Exception {
        reject("../mutable-receiver-v1/arity", "bump' with arity 0");
    }

    @Test void privateHelper() throws Exception { execute("private-helper"); }
    @Test void familyWins() throws Exception { execute("family-over-free"); }
    @Test void overload() throws Exception { execute("arity"); }
    @Test void blockScope() throws Exception { execute("scoped-shadow-does-not-leak"); }
    @Test void siblingScope() throws Exception { execute("sibling-branch-shadow"); }
    @Test void wrongArity() throws Exception { reject("wrong-arity-no-free-fallback", "read' with arity 0"); }
    @Test void parameter() throws Exception { reject("shadowed-parameter", "local 'read' shadows"); }
    @Test void branch() throws Exception { reject("scoped-shadow-in-branch", "local 'read' shadows"); }
    @Test void nested() throws Exception { reject("nested-branch-shadow", "local 'read' shadows"); }
    @Test void loopScope() throws Exception { execute("index-binder-does-not-leak"); }
    @Test void loopShadow() throws Exception { reject("index-binder-shadows-in-loop", "local 'read' shadows"); }
}
