package dev.oreslang.parser;

import java.nio.file.Files;
import java.nio.file.Path;

/** Static compatibility API for empty-actor fixtures. Never executes a guest. */
public final class FileSessionPreflight {
    public static void main(String[] args) throws Exception {
        var tokens = new Lexer(Files.readString(Path.of(args[0]))).scan();
        try {
            var catalog = UnarySessionPreflight.declarations(tokens);
            UnarySessionPreflight.check(catalog, ActorProtocolTypestateV1.withoutProtocolPrelude(tokens));
        } catch (IllegalArgumentException failure) {
            System.err.println(failure.getMessage());
            System.exit(1);
        }
        throw new AssertionError("missing static protocol diagnostic");
    }
}
