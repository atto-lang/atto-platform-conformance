import dev.oreslang.compiler.StaticNominalAotCompiler;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/** Build-time harness. No expectations or test labels enter the compiler. */
public final class CompileSignals {
    public static void main(String[] args) throws Exception {
        for (String arg : args) {
            Path source = Path.of(arg);
            Path output = Path.of(arg + ".classes");
            try {
                var artifact = StaticNominalAotCompiler.compileExecutable(source, Map.of(), output);
                Files.writeString(Path.of(arg + ".main"), artifact.binaryName());
            } catch (IllegalArgumentException e) {
                if (Files.exists(output)) throw new AssertionError("rejected source published classes", e);
                Files.writeString(Path.of(arg + ".diagnostic"), e.toString());
            }
        }
    }
}
