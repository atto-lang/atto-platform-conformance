//! Run from the conformance root with a clean, freshly packaged compiler checkout.
use serde_json::{json, Value};
use std::{
    env, fs,
    path::Path,
    process::{Command, ExitCode, Output},
};

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?} failed");
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}
fn java() -> Command {
    let mut c = Command::new("timeout");
    c.args([
        "--kill-after=10s",
        "120s",
        "java",
        "--enable-native-access=ALL-UNNAMED",
        "-XX:ActiveProcessorCount=2",
    ]);
    c
}
fn diagnostic(o: &Output, root: &Path) -> String {
    String::from_utf8_lossy(&o.stderr)
        .lines()
        .filter(|l| !l.starts_with("WARNING:"))
        .collect::<Vec<_>>()
        .join("\n")
        .replace(&format!("{}/", root.display()), "")
}
fn refused(id: &str, code: Option<&str>, message: &str) -> bool {
    let first = message.lines().next().unwrap_or("");
    let needed = match (id, code) {
        (_, Some(c)) => c,
        ("interface_mut_kept_by_implementation", _) => "does not implement interface",
        ("mut_lent_across_suspension", _)
            if first.contains("must be concrete owned task-safe data") =>
        {
            "must be concrete owned task-safe data"
        }
        ("mut_lent_across_suspension", _) => "E_OWNERSHIP",
        ("operator_after_rebind" | "take_in_signature", _) => "E_SIGNATURE",
        ("loan_forwarded_as_transfer" | "transfer_while_lent", _) => "E_BORROW",
        ("write_through_rebind", _) => "E_MUTABILITY",
        _ => return false,
    };
    first
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .any(|s| s == needed)
        || (needed.contains(' ') && first.contains(needed))
}
fn main() -> ExitCode {
    let args: Vec<_> = env::args().collect();
    assert!(
        matches!(args.len(), 3 | 4) && matches!(args[1].as_str(), "java" | "graal"),
        "usage: ownership-contract java|graal COMPILER_ROOT [v1|v2|v3|escapes]"
    );
    let backend = &args[1];
    let compiler = Path::new(&args[2]).canonicalize().unwrap();
    let root = env::current_dir().unwrap();
    let target = compiler.join("target");
    let classes = target.join("classes");
    let cp = format!(
        "{}:{}",
        classes.display(),
        fs::read_to_string(target.join("classpath.txt"))
            .unwrap()
            .trim()
    );
    let library = target.join(format!(
        "native/liboresthread.{}",
        env::consts::DLL_EXTENSION
    ));
    let contract = match args.get(3).map(String::as_str) {
        None | Some("v1") => "contracts/call-site-ownership-v1.json",
        Some("escapes") => "contracts/call-site-ownership-escapes.json",
        Some("v3") => "contracts/call-site-ownership-v3.json",
        Some("v2") => "contracts/call-site-ownership-v2.json",
        _ => panic!("expected v1, v2, v3 or escapes"),
    };
    let spec: Value = serde_json::from_slice(&fs::read(contract).unwrap()).unwrap();
    let mut results = json!({});
    let mut failures = 0;
    let head = git(&compiler, &["rev-parse", "HEAD"]);
    let clean = || {
        assert_eq!(
            git(
                &compiler,
                &[
                    "status",
                    "--porcelain",
                    "--untracked-files=all",
                    "--ignore-submodules=none"
                ]
            ),
            "",
            "dirty compiler checkout"
        )
    };
    clean();
    let version = java().arg("-version").output().unwrap();
    assert!(version.status.success());
    let entry = if backend == "java" {
        "dev.oreslang.compiler.StaticNominalAotCli"
    } else {
        "dev.oreslang.launcher.OresMain"
    };
    assert!(classes
        .join(format!("{}.class", entry.replace('.', "/")))
        .is_file());
    assert!(library.is_file());
    let cases = spec["required_cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for t in cases {
        let id = t["id"].as_str().unwrap();
        assert!(results.get(id).is_none());
        let file = root.join(t["path"].as_str().unwrap());
        assert!(file.is_file());
        let pass = match t["kind"].as_str() {
            Some("pass") => true,
            Some("fail") => false,
            _ => panic!("invalid case"),
        };
        let tmp = tempfile::tempdir().unwrap();
        let output = tmp.path().join("classes");
        let mut command = java();
        command
            .arg(format!("-Dores.thread.native.path={}", library.display()))
            .args(["-cp", &cp, entry]);
        if backend == "java" {
            command.arg(&file).arg(&output);
        } else {
            if !pass {
                command.arg("--check");
            }
            command.arg("--platform=server").arg(&file);
        }
        let out = command.output().unwrap();
        let mut error = diagnostic(&out, &root);
        let mut exit = None;
        if pass && backend == "graal" {
            exit = out.status.code();
        }
        if pass && backend == "java" && out.status.success() {
            let name = std::str::from_utf8(&out.stdout).unwrap().trim();
            assert!(name.starts_with("dev.oreslang.generated.Nominal_"));
            assert!(output
                .join(format!("{}.class", name.replace('.', "/")))
                .is_file());
            // Run the emitted application without the compiler's dependency classpath.
            let guest = java()
                .arg("-cp")
                .arg(env::join_paths([&output, &classes]).unwrap())
                .arg(name)
                .output()
                .unwrap();
            exit = guest.status.code();
            error = diagnostic(&guest, &root);
        }
        let ok = if pass {
            exit.map(i64::from) == Some(t["expected_exit"].as_i64().unwrap()) && error.is_empty()
        } else {
            out.status.code() == Some(1)
                && !output.exists()
                && refused(id, t["expected_error"].as_str(), &error)
        };
        if !ok {
            failures += 1;
        }
        eprintln!(
            "{id} {} {}",
            if ok { "PASS" } else { "FAIL" },
            error
                .lines()
                .next()
                .unwrap_or("")
                .chars()
                .take(320)
                .collect::<String>()
        );
        results[id] = json!({
            "matched": ok, "launcher_exit": out.status.code(), "guest_exit": exit,
            "diagnostic": error.lines().next().unwrap_or(""),
            "source_blob": git(&root,&["hash-object","--no-filters",file.to_str().unwrap()])
        });
    }
    clean();
    assert_eq!(head, git(&compiler, &["rev-parse", "HEAD"]));
    let report = json!({
        "backend": backend, "entry": entry, "compiler_commit": head,
        "compiler_tree": git(&compiler,&["rev-parse","HEAD^{tree}"]),
        "java": diagnostic(&version,&root), "platform": format!("{}-{}",env::consts::OS,env::consts::ARCH),
        "contract_blob": git(&root,&["hash-object",contract]), "failures": failures, "results": results
    });
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    if failures > 0 {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
#[test]
fn rejects_unrelated_errors() {
    assert!(!refused(
        "transfer_while_lent",
        None,
        "E_BORROW_MUT_REQUIRED"
    ));
    assert!(!refused(
        "take_in_signature",
        None,
        "missing file\n E_SIGNATURE"
    ));
    assert!(refused(
        "take_in_signature",
        None,
        "error: E_SIGNATURE: take! belongs at the call"
    ));
}

#[test]
fn expanded_contract_covers_all_permissions_and_signatures() {
    use std::collections::BTreeSet;
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let manifest: Value = serde_json::from_slice(
        &fs::read(root.join("contracts/call-site-ownership-v2.json")).unwrap(),
    )
    .unwrap();
    let cases = manifest["required_cases"].as_array().unwrap();
    assert!(cases.len() >= 100);
    let mut ids = BTreeSet::new();
    let mut files = BTreeSet::new();
    let mut sources = BTreeSet::new();
    for case in cases {
        let id = case["id"].as_str().unwrap();
        let path = case["path"].as_str().unwrap();
        assert!(ids.insert(id) && files.insert(path), "duplicate {id}");
        let src = fs::read_to_string(root.join(path)).unwrap();
        assert!(sources.insert(src.clone()), "duplicate source {id}");
        let kind = case["kind"].as_str().unwrap();
        assert!(path.ends_with(&format!("/{kind}/{id}.atto")));
        match kind {
            "pass" => assert!(
                case["expected_exit"].as_u64().unwrap() <= 255
                    && !src.starts_with("// expect-error:")
            ),
            "fail" => {
                if let Some(code) = case["expected_error"].as_str() {
                    assert_eq!(
                        src.lines().next().unwrap(),
                        format!("// expect-error: {code}"),
                        "{id}"
                    );
                } else {
                    assert!(path.starts_with("fixtures/call-site-ownership-v1/"));
                }
            }
            _ => panic!("bad kind {kind}"),
        }
    }
    for mode in ["plain", "mut", "rebind", "both"] {
        for op in ["read", "write", "replace", "take"] {
            let name = format!("{mode}_{op}");
            let case = cases.iter().find(|c| c["id"] == name).unwrap();
            let legal = match op {
                "read" => true,
                "write" => matches!(mode, "mut" | "both"),
                "replace" => matches!(mode, "rebind" | "both"),
                _ => mode != "plain",
            };
            assert_eq!(case["kind"] == "pass", legal, "{name}");
        }
    }
    for shape in [
        "positional",
        "named",
        "generic",
        "suspending",
        "method",
        "constructor",
        "interface",
        "callback",
        "lambda",
    ] {
        for op in ["take", "share", "borrow", "copy"] {
            let name = format!("signature_{shape}_{op}");
            let case = cases.iter().find(|c| c["id"] == name).unwrap();
            assert_eq!(case["expected_error"], "E_SIGNATURE");
        }
    }
}

#[test]
fn replay_baselines_match_evidence_and_fixture_blobs() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let contract = "contracts/call-site-ownership-v2.json";
    let spec: Value = serde_json::from_slice(&fs::read(root.join(contract)).unwrap()).unwrap();
    let contract_id = git(&root, &["hash-object", "--no-filters", contract]);
    let blobs: std::collections::BTreeMap<_, _> = spec["required_cases"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| {
            (
                c["id"].as_str().unwrap(),
                git(
                    &root,
                    &["hash-object", "--no-filters", c["path"].as_str().unwrap()],
                ),
            )
        })
        .collect();
    for (backend, file, baseline) in [
        ("graal", "graal-main-v2", true),
        ("java", "java-main-v2", true),
        ("llvm", "llvm", true),
        ("cranelift", "cranelift", true),
        ("net", "net", true),
        ("rs", "rs", true),
        ("rs-browser", "rs-browser", true),
        ("graal", "graal-trial", false),
        ("graal", "graal-snapshot-v2", false),
        ("java", "java-snapshot-v2", false),
        ("graal", "graal-integrated-v2", false),
        ("java", "java-current-merged-v2", false),
        ("java", "java-trial", false),
        ("java", "java-retention", false),
        ("net", "net-trial", false),
        ("rs", "rs-checked", false),
        ("rs-browser", "rs-browser-checked", false),
        ("llvm", "llvm-checked", false),
        ("cranelift", "cranelift-checked", false),
    ] {
        let data = root.join(format!("evidence/ownership-v2/{file}.json"));
        let report: Value = serde_json::from_slice(&fs::read(data).unwrap()).unwrap();
        assert_eq!(report["backend"], backend);
        assert_eq!(report["contract_blob"], contract_id);
        let results = report["results"].as_object().unwrap();
        assert_eq!(blobs.len(), results.len());
        let mut failures = Vec::new();
        for (id, hash) in &blobs {
            let outcome = &results[*id];
            assert_eq!(outcome["source_blob"], hash.as_str(), "{id} on {backend}");
            if !outcome["matched"].as_bool().unwrap() {
                failures.push(*id);
            }
        }
        assert_eq!(report["failures"], failures.len());
        for case in spec["required_cases"].as_array().unwrap() {
            let id = case["id"].as_str().unwrap();
            let result = &results[id];
            if !result["matched"].as_bool().unwrap() {
                continue;
            }
            if case["kind"] == "pass" {
                let expected = &case["expected_exit"];
                if matches!(backend, "java" | "graal") || result["native_cli"] == true {
                    assert_eq!(result["guest_exit"], *expected, "{file}/{id}");
                } else {
                    assert_eq!(result["printed"], *expected, "{file}/{id}");
                    let status = if backend == "net" {
                        expected.as_i64().unwrap()
                    } else {
                        0
                    };
                    assert_eq!(result["guest_exit"], status, "{file}/{id}");
                }
            } else {
                let key = if matches!(backend, "java" | "graal") {
                    "launcher_exit"
                } else {
                    "compile_exit"
                };
                assert_eq!(result[key], 1, "{file}/{id}");
                assert!(result["guest_exit"].is_null());
                assert_ne!(result["artifact"], true);
                assert!(!result["diagnostic"].as_str().unwrap().is_empty());
            }
        }
        if !baseline {
            continue;
        }
        let baseline = root.join(format!("tools/ownership-contract/baseline/{backend}.txt"));
        let allowed = fs::read_to_string(baseline).unwrap();
        assert_eq!(allowed.lines().collect::<Vec<_>>(), failures, "{backend}");
    }
}

#[test]
fn v3_keeps_v2_and_tests_nested_retention_and_control_flow() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let cases = |version| -> Vec<Value> {
        let path = root.join(format!("contracts/call-site-ownership-v{version}.json"));
        let contract: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(contract["version"], version);
        contract["required_cases"].as_array().unwrap().clone()
    };
    let old = cases(2);
    let expanded = cases(3);
    assert!(expanded.starts_with(&old));
    assert_eq!(expanded.len(), 200);
    let mut sources = std::collections::BTreeSet::new();
    let mut indexed = std::collections::BTreeMap::new();
    for case in &expanded {
        let id = case["id"].as_str().unwrap();
        let path = case["path"].as_str().unwrap();
        let kind = case["kind"].as_str().unwrap();
        assert!(path.ends_with(&format!("/{kind}/{id}.atto")));
        let source = fs::read_to_string(root.join(path)).unwrap();
        assert!(indexed.insert(id, case).is_none());
        if let Some(code) = case["expected_error"].as_str() {
            assert_eq!(kind, "fail");
            assert!(source.starts_with(&format!("// expect-error: {code}\n")));
        } else if kind == "pass" {
            assert!(case["expected_exit"].as_u64().unwrap() <= 255);
        } else {
            assert!(path.contains("ownership-v1/fail/"));
        }
        assert!(sources.insert(source));
    }
    let permissions = ["mut", "rebind", "both"];
    for outer in permissions {
        for inner in permissions {
            let stem = format!("relay_{outer}_into_{inner}");
            assert_eq!(
                indexed[format!("{stem}_take").as_str()]["expected_exit"],
                41
            );
            assert_eq!(
                indexed[format!("{stem}_borrow").as_str()]["expected_error"],
                "E_OWNERSHIP"
            );
        }
        for edge in [
            "catch_move",
            "cleanup_read",
            "loop_exit",
            "branch_skip",
            "branch_move",
        ] {
            assert_eq!(
                indexed[format!("{edge}_{outer}_take").as_str()]["kind"],
                "pass"
            );
            assert_eq!(
                indexed[format!("{edge}_{outer}_borrow").as_str()]["expected_error"],
                "E_OWNERSHIP"
            );
        }
    }
}

#[test]
fn release_reports_match_their_sources_and_observed_results() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    for (profile, count) in [("v3", 200), ("escapes", 9)] {
        let contract = format!("contracts/call-site-ownership-{profile}.json");
        let spec: Value = serde_json::from_slice(&fs::read(root.join(&contract)).unwrap()).unwrap();
        let blob = git(&root, &["hash-object", "--no-filters", &contract]);
        let mut cases = std::collections::BTreeMap::new();
        for case in spec["required_cases"].as_array().unwrap() {
            let path = case["path"].as_str().unwrap();
            let source = git(&root, &["hash-object", "--no-filters", path]);
            assert!(cases
                .insert(case["id"].as_str().unwrap(), (case, source))
                .is_none());
        }
        assert_eq!(cases.len(), count);
        for backend in ["java", "graal", "net", "llvm", "cranelift", "rs"] {
            let path = root.join(format!("evidence/ownership-{profile}/{backend}.json"));
            let report: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
            assert_eq!(report["backend"], backend);
            assert_eq!(report["contract_blob"], blob);
            assert_eq!(report["failures"], 0);
            let results = report["results"].as_object().unwrap();
            assert_eq!(results.len(), count);
            for (&id, (case, source)) in &cases {
                let r = &results[id];
                assert_eq!(r["matched"], true, "{backend} {id}");
                assert_eq!(r["source_blob"], source.as_str(), "{backend} {id}");
                let pass = case["kind"] == "pass";
                let jvm = matches!(backend, "java" | "graal");
                if jvm {
                    let exit = if !pass {
                        1
                    } else if backend == "java" {
                        0
                    } else {
                        case["expected_exit"].as_i64().unwrap()
                    };
                    assert_eq!(r["launcher_exit"], exit, "{backend} {id}");
                } else {
                    assert_eq!(r["compile_exit"], i32::from(!pass), "{backend} {id}");
                    assert_eq!(r["artifact"], pass, "{backend} {id}");
                }
                if pass {
                    let expected = case["expected_exit"].as_i64().unwrap();
                    let cli = r["native_cli"] == true;
                    if !jvm && !cli {
                        assert_eq!(r["printed"], expected, "{backend} {id}");
                    }
                    let status = if jvm || cli || backend == "net" {
                        expected
                    } else {
                        0
                    };
                    assert_eq!(r["guest_exit"], status, "{backend} {id}");
                } else {
                    assert!(r["guest_exit"].is_null() && r["printed"].is_null());
                    let message = r["diagnostic"].as_str().unwrap();
                    assert!(!message.is_empty());
                    if let Some(code) = case["expected_error"].as_str() {
                        assert!(
                            message
                                .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                                .any(|word| word == code),
                            "{backend} {id}"
                        );
                    }
                }
            }
        }
    }
}
