//! Run from the conformance root. Only the offline compiler gets the Maven
//! class path. Package one static driver so Native Image runs all positives
//! with one build and no class loading, reflection or source evaluation.
use std::{env, fs, path::Path, process::Command};

enum Expect {
    Value(i64),
    Error(&'static str),
}

use Expect::{Error, Value};
const SHADOW: &str = "local 'read' shadows an instance method";
const IMPLICIT: &[(&str, Expect)] = &[
    ("arity", Value(42)),
    ("private-helper", Value(42)),
    ("family-over-free", Value(42)),
    ("scoped-shadow-does-not-leak", Value(42)),
    ("sibling-branch-shadow", Value(42)),
    ("index-binder-does-not-leak", Value(42)),
    ("wrong-arity-no-free-fallback", Error("'read' with arity 0")),
    ("shadowed-parameter", Error(SHADOW)),
    ("scoped-shadow-in-branch", Error(SHADOW)),
    ("nested-branch-shadow", Error(SHADOW)),
    ("index-binder-shadows-in-loop", Error(SHADOW)),
];
const MUTABLE: &[(&str, Expect)] = &[
    ("updates", Value(42)),
    ("two-instances", Value(85)),
    ("two-fields", Value(51)),
    ("inferred", Value(42)),
    ("named", Value(42)),
    ("inferred-immutable", Error("E_MUTABILITY")),
    ("readonly-promise", Error("E_MUTABILITY")),
    ("chain", Value(51)),
    ("hidden", Error("private method 'Counter.bump'")),
    ("arity", Error("'bump' with arity 0")),
    ("immutable", Error("E_MUTABILITY")),
];

const INTERFACE: &[(&str, Expect)] = &[("inherited-writers", Value(42))];

fn run(cmd: &mut Command, expected: &str, mode: &str) {
    let out = cmd.env_remove("CLASSPATH").output().unwrap();
    assert!(out.status.success(), "{mode} failed: {}", String::from_utf8_lossy(&out.stderr));
    assert_eq!(String::from_utf8(out.stdout).unwrap(), expected, "{mode}");
    for result in expected.lines() {
        println!("PASS {mode} {result}");
    }
}

fn main() {
    let cp = env::var("COMPILER_CP").unwrap();
    let root = Path::new("direct-results");
    fs::create_dir(root).unwrap(); // refuse stale artifacts
    let classes = root.join("classes");
    let generated = classes.join("dev/oreslang/generated");
    fs::create_dir_all(&generated).unwrap();
    let mut driver = String::from("public final class ReceiverSuite { public static void main(String[] args) {\n");
    let mut expected = String::new();
    for (group, cases) in [("implicit", IMPLICIT), ("mutable", MUTABLE), ("interface", INTERFACE)] {
        for (name, outcome) in cases {
            let case = format!("{group}/{name}");
            let input = format!("fixtures/{group}-receiver-v1/{name}.atto");
            let output = root.join(&case);
            let result = Command::new("java")
                .args(["--enable-native-access=ALL-UNNAMED", "-cp", &cp,
                       "dev.oreslang.compiler.StaticNominalAotCli", &input])
                .arg(&output).output().unwrap();
            let stdout = String::from_utf8(result.stdout).unwrap();
            let stderr = String::from_utf8(result.stderr).unwrap();
            match outcome {
                Error(diag) => {
                    assert_eq!(result.status.code(), Some(1), "{case}: {stderr}");
                    assert!(stdout.is_empty() && !output.exists(), "{case}: unexpected artifact");
                    assert!(stderr.contains("SourceUnitDiagnosticException") && stderr.contains(diag),
                            "{case}: {stderr}");
                    println!("PASS direct rejection {case} {diag}");
                }
                Value(value) => {
                    assert!(result.status.success(), "{case}: {stderr}");
                    let class = stdout.trim();
                    let digest = class.strip_prefix("dev.oreslang.generated.Nominal_").unwrap();
                    assert!(digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()));
                    let package = output.join("dev/oreslang/generated");
                    assert!(package.join(format!("Nominal_{digest}.class")).is_file());
                    for entry in fs::read_dir(package).unwrap() {
                        let file = entry.unwrap().path();
                        if file.extension().is_some_and(|ext| ext == "class") {
                            let dest = generated.join(file.file_name().unwrap());
                            assert!(!dest.exists(), "duplicate generated class: {case}");
                            fs::copy(file, dest).unwrap();
                        }
                    }
                    driver.push_str(&format!("System.out.println(\"{case} \" + {class}.run());\n"));
                    expected.push_str(&format!("{case} {value}\n"));
                }
            }
        }
    }
    driver.push_str("}}\n");
    fs::write(root.join("ReceiverSuite.java"), driver).unwrap();
    // Small, explicit runtime allowlist. The compiler, Truffle and the Atto
    // interpreter are absent from both execution artifacts.
    let runtime = Path::new("dev/oreslang/runtime");
    fs::create_dir_all(classes.join(runtime)).unwrap();
    let support = ["GuestErrorValue", "GuestIntegerArithmetic", "GuestOrdinaryThrow",
                   "LogicalStackOverflowException", "LogicalStackQuota", "UntrappableTaskFailure"];
    for entry in fs::read_dir(Path::new("../source.java/target/classes").join(runtime)).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_str().unwrap();
        if let Some(stem) = name.strip_suffix(".class") {
            if support.contains(&stem.split('$').next().unwrap()) {
                fs::copy(&path, classes.join(runtime).join(name)).unwrap();
            }
        }
    }
    for cmd in [
        Command::new("javac").args(["--release", "22", "-proc:none", "-cp", "classes",
                                        "-d", "classes", "ReceiverSuite.java"]),
        Command::new("jar").args(["--create", "--file", "receivers.jar",
                                      "--main-class", "ReceiverSuite", "-C", "classes", "."]),
    ] {
        assert!(cmd.current_dir(root).status().unwrap().success());
    }
    run(Command::new("java").current_dir(root).args(["-jar", "receivers.jar"]), &expected, "direct-jar");
    assert!(Command::new("native-image").current_dir(root)
        .args(["--no-fallback", "-Ob", "-jar", "receivers.jar", "receivers"])
        .status().unwrap().success());
    run(&mut Command::new(root.join("receivers")), &expected, "direct-native");
}
