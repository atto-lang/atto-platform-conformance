// Compile in this directory with rustc --edition=2021 mutations.rs.
// A parse error, timeout or missed replacement never counts as a detected fault.
use std::io::Write;
use std::process::{Command, Stdio};

const SOURCE: &str = include_str!("test_epoch_oracle.py");

fn exercise(name: &str, source: &str, mutant: bool) {
    let mut child = Command::new("timeout")
        .args(["20s", "python3", "-IB", "-"])
        .stdin(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(source.as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    let log = String::from_utf8(out.stderr).unwrap();
    assert!(log.contains("Ran 14 tests in "), "{name}: {log}");
    if mutant {
        assert_eq!(out.status.code(), Some(1), "{name}: {log}");
        assert!(log.contains("FAILED (failures="), "{name}: {log}");
    } else {
        assert!(out.status.success() && log.trim_end().ends_with("OK"), "{log}");
    }
    println!("{name}: {}", log.lines().last().unwrap());
}

fn main() {
    exercise("original", SOURCE, false);
    let faults = [
        ("early publish",
            "result = self._evaluate(candidate, old, budget, cancelled)",
            "self._committed = Snapshot(old.epoch, MappingProxyType(dict(candidate)), old.versions, old.batch)\n            result = self._evaluate(candidate, old, budget, cancelled)"),
        ("double commit",
            "self._committed = result",
            "self._committed = result\n            self._committed = result"),
        ("bad failure",
            "self._busy = False\n\n\nclass Observed",
            "self._busy = False\n            if self.snapshot is old: self._committed = Snapshot(old.epoch+1,old.values,old.versions,old.batch)\n\n\nclass Observed"),
        ("stale branch",
            "return candidate[dep]",
            "return old.values[dep] if old and dep == 'c' else candidate[dep]"),
        ("expired delay",
            "else old.values[dep.name]",
            "else dep.seed"),
        ("alias",
            "MappingProxyType(candidate),",
            "candidate,"),
        ("ignore equal",
            "self._busy = True",
            "if all(old.values[k] == v for k,v in changes.items()): return old\n        self._busy = True"),
        ("increment on same value",
            "old.versions[name] + (candidate[name] != old.values[name])",
            "old.versions[name]+1"),
        ("wrap",
            "if old.epoch >= MAX_EPOCH:",
            "if False:"),
        ("skip last cancellation",
            "            if cancelled is not None and cancelled():\n                raise InterruptedError(\"cancelled\")\n            self._committed",
            "            self._committed"),
        ("budget off by one",
            "if not budget:",
            "if budget < 0:"),
    ];
    for (name, needle, replacement) in faults {
        assert_eq!(SOURCE.matches(needle).count(), 1, "{name}: update mutation site");
        exercise(name, &SOURCE.replacen(needle, replacement, 1), true);
    }
}
