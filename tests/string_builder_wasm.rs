//! Local execution probe for the Rust browser compiler. This is not a
//! provenance verifier. Use a trusted attoc and a fresh output directory.
use std::{env, fs, path::Path, process::Command};

fn check_blob(path: &Path, expected: &str) {
    let blob = Command::new("git")
        .args(["hash-object", "--"])
        .arg(path)
        .output()
        .unwrap();
    assert!(blob.status.success());
    assert_eq!(
        String::from_utf8(blob.stdout).unwrap().trim(),
        expected,
        "fixture mismatch for {}",
        path.display()
    );
}

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(args.len(), 4, "probe ATTOC CORE_SOURCE NEW_OUTPUT_DIR");
    let root = Path::new("fixtures/string-builder-v1");
    let core = Path::new(&args[2]);
    let dir = Path::new(&args[3]);
    check_blob(core, "53dd6d476fe642a12d6e6609792ef12662dd9f67");
    let source = fs::read_to_string(core).unwrap();
    let guest = fs::read_to_string(root.join("growth.atto")).unwrap();
    assert!(guest
        .strip_prefix(&source)
        .unwrap()
        .starts_with("\npub fnc main()"));
    fs::create_dir(dir).unwrap();
    let mut incomplete = false;
    for (case, positive, expected) in [
        ("growth", true, "ca2c8634106a714fee624736822c66694056b1dc"),
        (
            "core-imports",
            true,
            "e0ea3464c4b60127544b63800b76f4aeff38bdb7",
        ),
        (
            "inline-receiver",
            true,
            "12a914d4460d6783c986159e74a900fec6b55a95",
        ),
        (
            "imported-ascii",
            true,
            "e00f0b36aae83628267adf3da9c27264a01c6e53",
        ),
        ("builder", true, "da46c2b9ad776853b38024d1b04a9f33b1cc5ce7"),
        ("pair", true, "b4334315bbd8c3990da24ebcda9f51159404dd88"),
        (
            "after-move",
            false,
            "2319ed767313988b36d6022bffcce1ee39770acd",
        ),
        (
            "shared-write",
            false,
            "c41651259f5a7370e656dc212e94b5af4eddef61",
        ),
    ] {
        let input = root.join(format!("{case}.atto"));
        check_blob(&input, expected);
        let artifact = dir.join(format!("{case}.wasm"));
        assert!(!artifact.exists());
        let result = Command::new(&args[1])
            .arg(&input)
            .arg("-o")
            .arg(&artifact)
            .output()
            .unwrap();
        if !result.status.success() {
            assert!(!artifact.exists(), "artifact emitted on rejection");
            let err = String::from_utf8_lossy(&result.stderr);
            fs::write(dir.join(format!("{case}.stderr")), &result.stderr).unwrap();
            let status = if result.status.code() == Some(1) && err.contains("E_UNSUPPORTED:") {
                "UNSUPPORTED"
            } else if err.contains("E_IMPORT:") {
                "IMPORT_BLOCKED"
            } else if positive || result.status.code() != Some(1) {
                "FAILED"
            } else {
                "REVIEW_DIAGNOSTIC"
            };
            eprintln!("{case} {status} {err}");
            incomplete = true;
            continue;
        }
        assert!(positive, "{case} illegally compiled");
        let run = Command::new("node")
            .args([
                "-e",
                r#"
          const m = new WebAssembly.Module(require('node:fs').readFileSync(process.argv[1]));
          if (WebAssembly.Module.imports(m).length) throw Error('unexpected imports');
          const guest = new WebAssembly.Instance(m);
          if (guest.exports.main() !== 42n) throw Error('unexpected guest result');
          if (guest.exports.panic_code?.value) throw Error('guest panic');
        "#,
            ])
            .arg(artifact)
            .status()
            .unwrap();
        assert!(run.success(), "{case} guest execution failed");
        println!("{case} EXECUTED result=42");
    }
    if incomplete {
        std::process::exit(1);
    }
}
