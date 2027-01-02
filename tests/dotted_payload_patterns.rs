//! Opt-in native attoc -> real Wasm tests. Run each profile independently.
//! See fixtures/dotted-payload-patterns-v1/README.md.
#![forbid(unsafe_code)]

use std::{env, fs, path::Path, process::Command};

struct Scratch(std::path::PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0.join("guest.wasm"));
        let _ = fs::remove_dir(&self.0);
    }
}

fn check(case: &str, expected: &str) {
    let compiler = env::var_os("ATTOC_BIN").expect("set ATTOC_BIN to a verified attoc");
    assert!(Path::new(&compiler).is_absolute());
    let source = format!("fixtures/dotted-payload-patterns-v1/{case}.atto");
    let dir = env::temp_dir().join(format!(
        "atto-dotted-{}-{}",
        std::process::id(),
        case.replace('/', "-")
    ));
    fs::create_dir(&dir).unwrap();
    let scratch = Scratch(dir);
    let artifact = scratch.0.join("guest.wasm");
    let result = Command::new(compiler)
        .arg(&source)
        .arg("-o")
        .arg(&artifact)
        .output()
        .unwrap();
    let diagnostic = String::from_utf8_lossy(&result.stderr);
    if expected.starts_with("E_") {
        assert_eq!(result.status.code(), Some(1), "{diagnostic}");
        assert!(
            !artifact.try_exists().unwrap(),
            "{case}: unexpected artifact"
        );
        let fields = diagnostic
            .strip_prefix(&format!("{source}: "))
            .expect("missing diagnostic path");
        let mut parts = fields.splitn(4, ':');
        for _ in 0..2 {
            assert!(parts.next().unwrap().parse::<usize>().unwrap() > 0);
        }
        assert_eq!(parts.next().unwrap().trim(), expected, "{diagnostic}");
    } else {
        assert!(result.status.success(), "{diagnostic}");
        let guest = Command::new("node")
            .arg("tests/design-pattern-wasm-guest.mjs")
            .arg(&artifact)
            .output()
            .unwrap();
        assert!(
            guest.status.success(),
            "{}",
            String::from_utf8_lossy(&guest.stderr)
        );
        assert_eq!(
            String::from_utf8(guest.stdout).unwrap().trim_end(),
            expected
        );
    }
}

mod capture {
    use super::check;
    #[test]
    fn guarded_capture() {
        check(
            "capture/pass/guarded-capture",
            r#"{"value":"17","stdout":"42\nbusy\n1\n"}"#,
        );
    }
    #[test]
    fn discard() {
        check(
            "capture/pass/discard",
            r#"{"value":"17","stdout":"42\n1\n"}"#,
        );
    }
    #[test]
    fn no_discard_binding() {
        check("capture/fail/discard", "E_UNBOUND");
    }
    #[test]
    fn no_capture_leak() {
        check("capture/fail/scope", "E_UNBOUND");
    }
    #[test]
    fn guard_needs_fallback() {
        check("capture/fail/coverage", "E_MATCH");
    }
}

// A parser rejection must fail even the negative comparison cases.
mod comparison {
    use super::check;
    #[test]
    fn existing_value() {
        check(
            "comparison/pass/compare",
            r#"{"value":"17","stdout":"42\n1\n"}"#,
        );
    }
    #[test]
    fn unknown_is_not_a_binding() {
        check("comparison/fail/unknown", "E_UNBOUND");
    }
    #[test]
    fn comparison_needs_fallback() {
        check("comparison/fail/coverage", "E_MATCH");
    }
}
