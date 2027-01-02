//! Check native LLVM and Cranelift, managed .NET and Rust/Wasm against the same inputs.
use serde_json::{json, Value};
use std::{
    env, fs,
    path::Path,
    process::{Command, ExitCode},
};

fn tool(path: &Path) -> Command {
    let mut c = Command::new("timeout");
    c.args(["--kill-after=10s", "180s"]).arg(path);
    c
}
// The synchronous host calls oreslang_nominal_entry_v1. A suspending
// main exports a root step and must link against the native CLI runtime.
fn root_program(
    backend: &str,
    compiler: &Path,
    runtime: &Path,
    source: &Path,
    directory: &Path,
    runtime_objects: &Path,
) -> std::process::Output {
    let object = directory.join("guest.o");
    let emitted = if backend == "llvm" {
        let ir = directory.join("guest.ll");
        let result = tool(compiler)
            .arg("--emit-nominal-llvm-v1")
            .arg(source)
            .arg("-o")
            .arg(&ir)
            .output()
            .unwrap();
        if !result.status.success() {
            return result;
        }
        let cc = env::var_os("CC").unwrap_or_else(|| "clang".into());
        tool(Path::new(&cc))
            .args(["-O1", "-Wno-override-module", "-c"])
            .arg(ir)
            .arg("-o")
            .arg(&object)
            .output()
            .unwrap()
    } else {
        let result = tool(compiler)
            .arg("emit-hosted-nominal-object-v1")
            .arg(source)
            .output()
            .unwrap();
        if result.status.success() {
            fs::write(&object, &result.stdout).unwrap();
        }
        result
    };
    if !emitted.status.success() {
        return emitted;
    }
    // The CLI includes the C++ scheduler and runtime. Give this build a
    // separate budget without extending guest or compiler time limits.
    Command::new("timeout")
        .args(["--kill-after=10s", "900s", "bash"])
        .env("ATTO_RUNTIME_OBJECTS", runtime_objects)
        .arg(runtime.join("scripts/build-native-source-cli.sh"))
        .arg(object)
        .arg(directory)
        .output()
        .unwrap()
}
fn git(path: &Path, args: &[&str]) -> String {
    let o = Command::new("git")
        .current_dir(path)
        .args(args)
        .output()
        .unwrap();
    assert!(o.status.success());
    String::from_utf8(o.stdout).unwrap().trim().into()
}
fn identity(root: &Path) -> Value {
    assert_eq!(
        git(root, &["status", "--porcelain", "--untracked-files=all"]),
        "",
        "compiler must be clean"
    );
    json!({"commit":git(root,&["rev-parse","HEAD"]),"tree":git(root,&["rev-parse","HEAD^{tree}"])})
}
fn main() -> ExitCode {
    let a: Vec<_> = env::args().collect();
    assert!(
        a.len() >= 3,
        "portable BACKEND ROOT [LLVM_RUNTIME_ROOT | NET_COMPILER_DIR NET_RUNTIME_DIR]"
    );
    let root = Path::new(&a[2]).canonicalize().unwrap();
    let backend = a[1].as_str();
    let (script, binary) = match backend {
        "net" => ("scripts/compile-shared-program.sh", ""),
        "cranelift" => (
            "scripts/compile-nominal-aot.sh",
            "target/debug/orescranelift",
        ),
        "llvm" => (
            "scripts/compile-nominal-aot.sh",
            "nominal-compiler/target/debug/atto-llvm",
        ),
        "rs-browser" => ("", "target/debug/attoc"),
        "rs" => ("", "nominal/wasm/target/debug/atto-nominal-wasm"),
        _ => panic!("unsupported backend"),
    };
    let compiler = identity(&root);
    let runtime = if backend == "cranelift" {
        Path::new(&a[3]).canonicalize().unwrap()
    } else {
        root.clone()
    };
    let runtime_revision = identity(&runtime);
    let contract = if a.last().is_some_and(|arg| arg == "escapes") {
        "contracts/call-site-ownership-escapes.json"
    } else if a.last().is_some_and(|arg| arg == "v3") {
        "contracts/call-site-ownership-v3.json"
    } else {
        "contracts/call-site-ownership-v2.json"
    };
    let spec: Value = serde_json::from_slice(&fs::read(contract).unwrap()).unwrap();
    let mut results = json!({});
    let mut failures = 0;
    let work = tempfile::tempdir().unwrap();
    for case in spec["required_cases"].as_array().unwrap() {
        let id = case["id"].as_str().unwrap();
        assert!(results.get(id).is_none());
        let source = Path::new(case["path"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let root_entry = matches!(backend, "llvm" | "cranelift")
            && fs::read_to_string(&source)
                .unwrap()
                .lines()
                .any(|line| line.trim_start().starts_with("pub susp fnc main("));
        let output = dir.path().join(if root_entry {
            "native-cli"
        } else if matches!(backend, "rs" | "rs-browser") {
            "guest.wasm"
        } else {
            "guest"
        });
        let mut cmd = if matches!(backend, "rs" | "rs-browser") {
            tool(&root.join(binary))
        } else {
            tool(Path::new("sh"))
        };
        if matches!(backend, "rs" | "rs-browser") {
            cmd.arg(&source).arg("-o").arg(&output);
        } else {
            cmd.arg(root.join(script));
            if backend == "net" {
                cmd.args(&a[3..5]);
            } else {
                cmd.arg(root.join(binary))
                    .env(
                        "ATTO_NATIVE_RUNTIME",
                        runtime.join("src/main/cpp/oreslang/runtime"),
                    )
                    .env("ATTO_RUNTIME_OBJECTS", work.path());
            }
            cmd.arg(&source).arg(&output);
        }
        let out = if root_entry {
            root_program(
                backend,
                &root.join(binary),
                &runtime,
                &source,
                dir.path(),
                work.path(),
            )
        } else {
            cmd.output().unwrap()
        };
        let error = String::from_utf8_lossy(&out.stderr)
            .replace(&format!("{}/", env::current_dir().unwrap().display()), "");
        let mut guest_exit = None;
        let mut printed = None;
        let accepted = out.status.success() && output.is_file();
        let ok = match case["kind"].as_str().unwrap() {
            "pass" if accepted => {
                let guest = if matches!(backend, "rs" | "rs-browser") {
                    tool(Path::new("node"))
                        .arg(root.join("nominal/run.mjs"))
                        .arg(&output)
                        .output()
                        .unwrap()
                } else {
                    tool(&output).output().unwrap()
                };
                guest_exit = guest.status.code();
                printed = String::from_utf8_lossy(&guest.stdout)
                    .trim()
                    .parse::<i32>()
                    .ok();
                let expected = i32::try_from(case["expected_exit"].as_i64().unwrap()).unwrap();
                if root_entry {
                    guest_exit == Some(expected)
                } else {
                    printed == Some(expected)
                        && guest_exit == Some(if backend == "net" { expected } else { 0 })
                }
            }
            "pass" => false,
            "fail" => {
                let reason = error.lines().next().unwrap_or("");
                let matches = if let Some(code) = case["expected_error"].as_str() {
                    reason
                        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                        .any(|s| s == code)
                } else {
                    match id {
                        "interface_mut_kept_by_implementation" => {
                            reason.contains("interface implementation")
                                || reason.contains("does not implement interface")
                        }
                        "mut_lent_across_suspension" => {
                            reason.contains("suspension") && reason.contains("loan")
                        }
                        "operator_after_rebind" | "take_in_signature" => {
                            reason.contains("E_SIGNATURE")
                                || reason.contains("ownership operator belongs")
                        }
                        "loan_forwarded_as_transfer" | "transfer_while_lent" => {
                            reason.contains("E_BORROW:")
                        }
                        "write_through_rebind" => {
                            reason.contains("E_MUTABILITY:") || reason.contains("readonly loan")
                        }
                        _ => false,
                    }
                };
                out.status.code() == Some(1) && !output.exists() && matches
            }
            _ => panic!("invalid case"),
        };
        if !ok {
            failures += 1;
        }
        eprintln!(
            "{id} {} {:?} {}",
            if ok { "PASS" } else { "FAIL" },
            out.status.code(),
            error.lines().next().unwrap_or("")
        );
        results[id] = json!({
 "native_cli":root_entry, "matched":ok, "compile_exit":out.status.code(),"artifact":output.is_file(),
 "guest_exit":guest_exit,"printed":printed,"diagnostic":error.lines().next().unwrap_or(""),
 "source_blob":git(Path::new("."),&["hash-object","--no-filters",source.to_str().unwrap()])});
    }
    assert_eq!(compiler, identity(&root));
    assert_eq!(runtime_revision, identity(&runtime));
    let report = json!({"backend":backend,"compiler":compiler,"runtime_source":runtime_revision,
 "platform":format!("{}-{}",env::consts::OS,env::consts::ARCH),
 "contract_blob":git(Path::new("."),&["hash-object",contract]),"failures":failures,"results":results});
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    if failures > 0 {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
