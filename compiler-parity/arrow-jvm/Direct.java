import dev.oreslang.compiler.StaticNominalAotCompiler;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.regex.Pattern;

/** Produce class files for a separate JVM. There is no evaluator fallback. */
public final class Direct {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        for (String row : Files.readAllLines(dir.resolve("cases.tsv"))) {
            String[] fields = row.split("\t");
            String id = fields[0], expected = fields[1];
            Path source = dir.resolve(id + ".atto"), out = dir.resolve(id);
            try {
                var generated = StaticNominalAotCompiler.compileExecutable(source, Map.of(), out);
                if (expected.startsWith("E_")) throw new AssertionError("accepted " + id);
                String binary = generated.binaryName();
                if (!Files.isRegularFile(out.resolve(binary.replace('.', '/') + ".class")))
                    throw new AssertionError("missing class for " + id);
                Files.writeString(dir.resolve(id + ".entry"), binary);
            } catch (IllegalArgumentException error) {
                if (!expected.startsWith("E_") || Files.exists(out)
                        || !Pattern.compile("\\b" + expected + "\\b").matcher(error.getMessage()).find())
                    throw new AssertionError(id + " expected " + expected, error);
                Files.writeString(dir.resolve(id + ".denied"), expected);
            }
        }
    }
}
