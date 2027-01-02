import com.oracle.truffle.api.Truffle;
import dev.oreslang.launcher.OresMain;

/** Identify the runtime in the same JVM that executes the guest. */
public final class InterpreterGuest {
    public static void main(String[] args) {
        String runtime = Truffle.getRuntime().getClass().getName();
        System.err.println("ATTO_ENGINE " + runtime);
        OresMain.main(args);
    }
}
