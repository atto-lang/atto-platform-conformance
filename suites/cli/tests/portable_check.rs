use serde_json::Value;
use std::{path::{Path, PathBuf}, process::{Command, Output}};

struct Backend { name: &'static str, program: PathBuf, script: Option<PathBuf> }
impl Backend {
    fn run(&self, path: &Path) -> Output {
        let mut command = Command::new(&self.program);
        if let Some(script) = &self.script { command.arg(script); }
        command.args(["--diagnostic-format=jsonl", "--check"]).arg(path);
        let out = command.output().expect("qualified backend must start");
        assert!(out.stdout.is_empty(), "{} polluted stdout", self.name);
        out
    }
}

fn absolute_env(name: &str) -> PathBuf {
    let p = PathBuf::from(std::env::var_os(name).unwrap_or_else(|| panic!("missing required {name}")));
    assert!(p.is_absolute() && p.is_file(), "{name} must be an existing absolute file");
    p
}
fn record(out: &Output) -> Value {
    let raw = std::str::from_utf8(&out.stderr).expect("UTF-8 stderr");
    assert_eq!(raw.lines().count(), 1, "exactly one JSONL record");
    assert!(raw.ends_with('\n'));
    let v: Value = serde_json::from_str(raw).expect("valid JSON diagnostic");
    assert_eq!(v["schemaVersion"], 1);
    assert_eq!(v["severity"], "error");
    assert_eq!(v["related"], serde_json::json!([]));
    assert_eq!(v["fixes"], serde_json::json!([]));
    v
}

#[test]
#[ignore = "requires exact public backend builds; run ci/qualify.sh"]
fn actual_js_and_forge_diagnostic_transport() {
    let backends = [
        Backend { name:"js", program:absolute_env("ATTO_NODE"), script:Some(absolute_env("ATTO_JS_CHECK")) },
        Backend { name:"forge", program:absolute_env("ATTO_FORGE_CHECK"), script:None },
    ];
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let positive = root.join("accepted.atto");
    let missing = root.join("missing_input.atto");
    assert!(!missing.exists(), "missing fixture must actually be absent");
    let mut unresolved_records = Vec::new();
    for backend in backends {
        let out=backend.run(&positive);
        assert_eq!(out.status.code(), Some(0), "{} positive: {:?}",backend.name,out);
        assert!(out.stderr.is_empty());
        let mut records=Vec::new();
        for name in ["unresolved.atto","unicode_offset.atto"] {
            let p=root.join(name);
            let bytes=std::fs::read(&p).unwrap();
            let start=std::str::from_utf8(&bytes).unwrap().find("missing").unwrap();
            let out=backend.run(&p);
            assert_eq!(out.status.code(),Some(1),"{} {name}: {:?}",backend.name,out);
            let v=record(&out);
            assert_eq!(v["code"], "ATTO-E-NAME-UNRESOLVED");
            assert_eq!(v["phase"], "resolve");
            assert_eq!(v["subject"], "missing");
            assert_eq!(v["primary"], serde_json::json!({"file":name,"startByte":start,"endByte":start+7}));
            assert_eq!(std::fs::read(&p).unwrap(),bytes);
            records.push(v);
        }
        unresolved_records.push(records);
        for (p,code,phase) in [(root.join("unsupported.atto"),"ATTO-E-CAPABILITY-UNSUPPORTED","capability"),(missing.clone(),"ATTO-E-IO","io")] {
            let out=backend.run(&p);
            assert_eq!(out.status.code(),Some(2),"{}: {:?}",backend.name,out);
            let v=record(&out);
            assert_eq!(v["code"],code);
            assert_eq!(v["phase"],phase);
            assert!(v["primary"].is_null() && v["subject"].is_null());
        }
        println!("{}: 5 actual compiler check transport cases passed", backend.name);
    }
    assert_eq!(unresolved_records[0],unresolved_records[1],"portable structured diagnostic mismatch");
}
