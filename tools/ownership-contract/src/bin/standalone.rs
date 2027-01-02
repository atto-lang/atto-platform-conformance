//! Independent source-checker replay. This never launches a compiler or a guest.
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    env, fs,
    path::Path,
    process::{Command, ExitCode},
};

fn git(root: &Path, args: &[&str]) -> String {
    let result = Command::new("git")
        .current_dir(root)
        .args(args)
        .output()
        .unwrap();
    assert!(result.status.success(), "git {args:?} failed");
    String::from_utf8(result.stdout).unwrap().trim().to_owned()
}

fn identity(root: &Path, bin: &Path) -> Value {
    assert_eq!(
        git(
            root,
            &[
                "status",
                "--porcelain",
                "--untracked-files=all",
                "--ignore-submodules=none"
            ]
        ),
        "",
        "dirty checker checkout"
    );
    json!({"commit":git(root,&["rev-parse","HEAD"]), "tree":git(root,&["rev-parse","HEAD^{tree}"]),
        "binary_blob":git(root,&["hash-object","--no-filters",bin.to_str().unwrap()])})
}

fn indexed(report: &Value, count: usize) -> BTreeMap<&str, Vec<&str>> {
    assert_eq!(report["schema"], "atto-borrow-check-v1");
    let summary = &report["summary"];
    assert_eq!(summary["assurance"], "source-rules");
    assert_eq!(summary["files"], count);
    let mut files = BTreeMap::new();
    let mut errors = 0usize;
    for file in report["files"].as_array().unwrap() {
        let path = file["path"].as_str().unwrap();
        let mut codes = Vec::new();
        for finding in file["findings"].as_array().unwrap() {
            assert_eq!(finding["path"], path);
            match finding["severity"].as_str().unwrap() {
                "error" => {
                    let code = finding["code"].as_str().unwrap();
                    assert!(code.starts_with("E_"));
                    codes.push(code);
                    errors += 1;
                }
                "warning" => (),
                level => panic!("unknown severity {level}"),
            }
        }
        assert!(files.insert(path, codes).is_none(), "duplicate {path}");
    }
    assert_eq!(files.len(), count);
    assert_eq!(summary["errors"], errors);
    files
}

fn matches_case(case: &Value, codes: &[&str]) -> bool {
    let expected = case["expected_error"].as_str();
    match case["kind"].as_str().unwrap() {
        "pass" => codes.is_empty(),
        "fail" => {
            !codes.is_empty()
                && codes.iter().all(|&code| {
                    // v1 of the standalone CLI uses a specific code for this one
                    // signature violation. Keep the original code in the receipt.
                    let canonical = match code {
                        "E_OWNERSHIP_OPERATOR_IN_SIGNATURE" => "E_SIGNATURE",
                        other => other,
                    };
                    match expected {
                        Some(required) => canonical == required,
                        None => matches!(
                            canonical,
                            "E_SIGNATURE"
                                | "E_BORROW"
                                | "E_OWNERSHIP"
                                | "E_SUSPEND_WITH_LIVE_LOAN"
                                | "E_MUTABILITY"
                        ),
                    }
                })
        }
        kind => panic!("unknown case kind {kind}"),
    }
}

fn source_blobs(cases: &[Value]) -> Vec<String> {
    let mut args = vec!["hash-object", "--no-filters", "--"];
    args.extend(cases.iter().map(|case| case["path"].as_str().unwrap()));
    let blobs: Vec<_> = git(Path::new("."), &args)
        .lines()
        .map(str::to_owned)
        .collect();
    assert_eq!(blobs.len(), cases.len());
    blobs
}

// Both producers already verify their own diagnostics and process statuses.
// Require the same inputs and independent evidence of admission or rejection.
fn agrees(reference: &Value, report: &Value) -> bool {
    let (Some(cases), Some(rows)) = (
        reference["cases"].as_object(),
        report["results"].as_object(),
    ) else {
        return false;
    };
    let Some(blob) = reference["contract_blob"].as_str() else {
        return false;
    };
    let Some(backend) = report["backend"].as_str() else {
        return false;
    };
    let jvm = match backend {
        "graal" | "java" => true,
        "net" | "llvm" | "cranelift" | "rs" => false,
        _ => return false,
    };
    reference["assurance"] == "source-rules"
        && !cases.is_empty()
        && reference["matched"] == cases.len()
        && reference["total"] == cases.len()
        && rows.len() == cases.len()
        && report["failures"] == 0
        && report["contract_blob"] == blob
        && cases.iter().all(|(id, check)| {
            let Some(row) = rows.get(id) else {
                return false;
            };
            let Some(codes) = check["codes"].as_array() else {
                return false;
            };
            let Some(source) = check["source_blob"].as_str() else {
                return false;
            };
            if row["source_blob"] != source
                || row["matched"] != true
                || check["matched"] != true
                || row.get("guest_exit").is_none()
            {
                return false;
            }
            if codes.is_empty() {
                let Some(expected) = check["expected_exit"].as_i64() else {
                    return false;
                };
                if jvm {
                    row["guest_exit"] == expected
                        && row["launcher_exit"] == if backend == "java" { 0 } else { expected }
                } else {
                    row["native_cli"].is_boolean()
                        && row["artifact"] == true
                        && row["compile_exit"] == 0
                        && if row["native_cli"] == true {
                            row["guest_exit"] == expected
                        } else {
                            row["printed"] == expected
                                && row["guest_exit"] == if backend == "net" { expected } else { 0 }
                        }
                }
            } else {
                check["expected_exit"].is_null()
                    && row["guest_exit"].is_null()
                    && row["diagnostic"].as_str().is_some_and(|d| !d.is_empty())
                    && if jvm {
                        row["launcher_exit"] == 1
                    } else {
                        row["compile_exit"] == 1 && row["artifact"] == false
                    }
            }
        })
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args().collect();
    assert_eq!(
        args.len(),
        4,
        "usage: standalone CHECKER_ROOT CHECKER_BINARY v2|v3|escapes | standalone compare REFERENCE REPORT"
    );
    if args[1] == "compare" {
        let read = |file: &str| serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
        let reference = read(&args[2]);
        let report = read(&args[3]);
        if !agrees(&reference, &report) {
            eprintln!("Independent ownership results are incomplete or disagree");
            return ExitCode::FAILURE;
        }
        println!(
            "Verified {} source and execution verdicts for {}",
            reference["total"], report["backend"]
        );
        return ExitCode::SUCCESS;
    }
    let root = Path::new(&args[1]).canonicalize().unwrap();
    let bin = Path::new(&args[2]).canonicalize().unwrap();
    let (contract, count) = match args[3].as_str() {
        "v2" => ("contracts/call-site-ownership-v2.json", 116),
        "v3" => ("contracts/call-site-ownership-v3.json", 200),
        "escapes" => ("contracts/call-site-ownership-escapes.json", 9),
        _ => panic!("expected v2, v3 or escapes"),
    };
    let spec: Value = serde_json::from_slice(&fs::read(contract).unwrap()).unwrap();
    let cases = spec["required_cases"].as_array().unwrap();
    assert_eq!(cases.len(), count);
    let checker = identity(&root, &bin);
    let sources = source_blobs(cases);
    let output = Command::new("timeout")
        .args(["--kill-after=10s", "120s"])
        .arg(&bin)
        .args(["check", "--format", "json"])
        .args(cases.iter().map(|case| case["path"].as_str().unwrap()))
        .output()
        .unwrap();
    assert_eq!(
        output.status.code(),
        Some(1),
        "expected findings, got {}: {}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        identity(&root, &bin),
        checker,
        "checker changed during replay"
    );
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    let mut files = indexed(&report, count);
    let mut results = BTreeMap::new();
    let mut failures = 0;
    assert_eq!(
        source_blobs(cases),
        sources,
        "fixture changed during replay"
    );
    for (case, source) in cases.iter().zip(sources) {
        let id = case["id"].as_str().unwrap();
        let path = case["path"].as_str().unwrap();
        let codes = files
            .remove(path)
            .unwrap_or_else(|| panic!("missing {path}"));
        let matched = matches_case(case, &codes);
        if !matched {
            failures += 1;
            eprintln!("{id} {codes:?}");
        }
        assert!(results
            .insert(id, json!({"path":path,"source_blob":source,"matched":matched,"codes":codes,"expected_exit":case["expected_exit"]}))
            .is_none());
    }
    assert!(files.is_empty());
    let current = Path::new(".");
    println!("{}", serde_json::to_string_pretty(&json!({
        "checker":checker,"assurance":"source-rules","contract":contract,"contract_blob":git(current,&["hash-object","--no-filters",contract]),
        "platform":git(current,&["rev-parse","HEAD"]),"matched":count-failures,"total":count,"cases":results
    })).unwrap());
    if failures == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compiler_evidence_requires_matching_source_and_executed_guests() {
        let reference = json!({"assurance":"source-rules","total":2,"matched":2,"contract_blob":"v",
            "cases":{"a":{"matched":true,"source_blob":"a","codes":[],"expected_exit":42},
                     "b":{"matched":true,"source_blob":"b","codes":["E_MOVED"]}}});
        let mut actual = json!({"backend":"java","failures":0,"contract_blob":"v","results":{
            "a":{"source_blob":"a","matched":true,"guest_exit":42,"launcher_exit":0},
            "b":{"source_blob":"b","matched":true,"guest_exit":null,"launcher_exit":1,"diagnostic":"E_MOVED"}}});
        assert!(agrees(&reference, &actual));
        for key in ["contract_blob", "backend", "results"] {
            let mut changed = actual.clone();
            changed[key] = json!("wrong");
            assert!(!agrees(&reference, &changed));
        }
        let mut missing = actual.clone();
        missing["results"]["b"]
            .as_object_mut()
            .unwrap()
            .remove("guest_exit");
        assert!(!agrees(&reference, &missing));
        missing["results"].as_object_mut().unwrap().remove("b");
        assert!(!agrees(&reference, &missing));
        for (id, key, value) in [
            ("a", "source_blob", json!("other")),
            ("b", "matched", json!(false)),
            ("a", "guest_exit", Value::Null),
            ("b", "launcher_exit", json!(124)),
            ("b", "guest_exit", json!(1)),
        ] {
            let mut changed = actual.clone();
            changed["results"][id][key] = value;
            assert!(!agrees(&reference, &changed));
        }
        actual["backend"] = json!("llvm");
        assert!(!agrees(&reference, &actual));
        let results = &mut actual["results"];
        results["a"]["compile_exit"] = json!(0);
        results["a"]["artifact"] = json!(true);
        results["a"]["native_cli"] = json!(true);
        results["b"]["compile_exit"] = json!(1);
        results["b"]["artifact"] = json!(false);
        assert!(agrees(&reference, &actual));
        actual["results"]["b"]["artifact"] = json!(true);
        assert!(!agrees(&reference, &actual));
    }
    #[test]
    fn only_the_specific_signature_diagnostic_is_normalized() {
        let case = json!({"kind":"fail","expected_error":"E_SIGNATURE"});
        assert!(matches_case(&case, &["E_OWNERSHIP_OPERATOR_IN_SIGNATURE"]));
        for wrong in [&[][..], &["E_BORROW"], &["E_SIGNATURE", "E_SOURCE_BUDGET"]] {
            assert!(!matches_case(&case, wrong));
        }
        assert!(!matches_case(
            &json!({"kind":"fail","expected_error":"E_MUTABILITY"}),
            &["E_BORROW"]
        ));
        assert!(!matches_case(&json!({"kind":"pass"}), &["E_MOVED"]));
        assert!(!matches_case(&json!({"kind":"fail"}), &["E_PARSE"]));
    }

    fn sample() -> Value {
        json!({"schema":"atto-borrow-check-v1","summary":{"assurance":"source-rules","files":2,"errors":0},
        "files":[{"path":"a","findings":[]},{"path":"b","findings":[{"severity":"warning","path":"b","code":"W_OLD"}]}]})
    }
    #[test]
    fn warnings_cannot_satisfy_a_rejection() {
        let report = sample();
        let files = indexed(&report, 2);
        assert!(!matches_case(&json!({"kind":"fail"}), &files["b"]));
    }
    #[test]
    #[should_panic(expected = "duplicate")]
    fn a_duplicate_cannot_replace_a_missing_file() {
        let mut report = sample();
        report["files"][1] = report["files"][0].clone();
        indexed(&report, 2);
    }
}
