import dev.oreslang.compiler.OresCompiler;
import org.graalvm.polyglot.Context;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;

/** Parse denials in the production frontend. Execute positives in fresh contexts. */
public final class Truffle {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        for (String row : Files.readAllLines(dir.resolve("cases.tsv"))) {
            String[] fields = row.split("\t");
            String id = fields[0], expected = fields[1];
            String source = Files.readString(dir.resolve(id + ".atto"));
            try {
                OresCompiler.parseAndTypeCheck(source);
                if (expected.startsWith("E_")) throw new AssertionError("accepted " + id);
            } catch (IllegalArgumentException error) {
                if (!expected.startsWith("E_")
                        || !Pattern.compile("\\b" + expected + "\\b").matcher(error.getMessage()).find())
                    throw new AssertionError(id + " expected " + expected, error);
                Files.writeString(dir.resolve(id + ".denied"), expected);
                continue;
            }
            try (Context context = Context.newBuilder("ores").allowAllAccess(false)
                    .allowExperimentalOptions(true).option("engine.Compilation", "false").build()) {
                long value = context.eval("ores", source).asLong();
                Files.writeString(dir.resolve(id + ".actual"), Long.toString(value));
            }
        }
    }
}
