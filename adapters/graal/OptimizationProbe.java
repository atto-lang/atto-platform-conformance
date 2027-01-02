import dev.oreslang.OresLanguage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Source;

/** A positive control for the JVM optimizer. Receiver calls may still be interpreted. */
public final class OptimizationProbe {
    public static void main(String[] args) throws Exception {
        var output = new ByteArrayOutputStream();
        var source = Source.newBuilder(OresLanguage.ID, Path.of(args[0]).toFile())
                .mimeType(OresLanguage.MIME_TYPE).build();
        try (var context = Context.newBuilder(OresLanguage.ID).out(output)
                .allowExperimentalOptions(true)
                .option("engine.CompileImmediately", "true")
                .option("engine.BackgroundCompilation", "false")
                .option("engine.TraceCompilation", "true").build()) {
            context.eval(source);
        }
        String result = output.toString(StandardCharsets.UTF_8);
        if (!result.equals("3000|8")) throw new AssertionError("unexpected guest result " + result);
        System.out.println("scalar probe returned " + result);
    }
}
