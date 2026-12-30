import dev.oreslang.parser.Parser;
import dev.oreslang.types.TypeChecker;
import java.nio.file.Files;
import java.nio.file.Path;
import org.graalvm.polyglot.Context;

// This checks the JVM frontend and executes positive guests through the
// Java backend. It makes no native-image or artifact suppression claim.
public final class BorrowedStringProbe {
    public static void main(String[] paths) throws Exception {
        int ran = 0, rejected = 0;
        for (String path : paths) {
            Path file = Path.of(path);
            String source = Files.readString(file);
            String kind = file.getFileName().toString().split("-", 2)[0];
            var program = Parser.parse(source);
            try {
                TypeChecker.check(program);
            } catch (IllegalArgumentException failure) {
                String message = failure.getMessage();
                boolean expected = switch (kind) {
                    case "borrowed_field" -> message.contains("E_MOVE_FROM_BORROWED_FIELD");
                    case "transfer" -> (message.contains("E_MUTABILITY") && message.contains("rt take")
                            && message.contains("field")) || (message.contains("E_MOVE_UNPROVEN")
                            && message.contains("projection"));
                    case "share" -> message.contains("E_UNSUPPORTED") && message.contains("Shared<T>");
                    default -> false;
                };
                if (!expected) throw new AssertionError(path, failure);
                rejected++;
                continue;
            }
            if (!kind.equals("run")) throw new AssertionError("Unexpected acceptance " + path);
            try (Context ctx = Context.newBuilder(dev.oreslang.OresLanguage.ID).build()) {
                if (ctx.eval(dev.oreslang.OresLanguage.ID, source).asInt() != 42)
                    throw new AssertionError("Wrong guest result " + path);
            }
            ran++;
        }
        if (ran != 60 || rejected != 108) throw new AssertionError("Incomplete matrix");
        System.out.println("executed=" + ran + " rejected=" + rejected);
    }
}
