/** Return the full value without truncating it to a process exit status. */
public final class Result {
    public static void main(String[] args) throws Exception {
        try {
            Class.forName("org.graalvm.polyglot.Context");
            throw new AssertionError("polyglot evaluator on the direct guest classpath");
        } catch (ClassNotFoundException expected) {
            // Only runtime helpers, the generated guest and this probe are on the classpath.
        }
        System.out.print((long) Class.forName(args[0]).getMethod("run").invoke(null));
    }
}
