//! Run the JVM and Node guest adapters bundled with the matrix.
use crate::run_child;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::env;
use std::ffi::OsStr;
use std::io::{Seek, Write};
use std::path::Path;
use std::process::Command;

const MIN_TIMEOUT: u64 = 180;

fn execute(command: &mut Command, seconds: u64) -> Result<(), String> {
    let status = run_child(command, seconds)?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{:?} failed with {status}", command.get_program()))
    }
}

fn java_lines(mut input: impl Write, suite: &[Value]) -> Result<(), String> {
    for case in suite {
        let id = case["id"].as_str().ok_or("missing guest case id")?;
        let expected = case["expected"]
            .as_object()
            .ok_or_else(|| format!("{id}: missing expected outcome"))?;
        let value = match expected.get("decimal").or_else(|| expected.get("code")) {
            Some(value) => value
                .as_str()
                .ok_or_else(|| format!("{id}: invalid expectation"))?,
            None => "reject",
        };
        for key in ["source", "control"] {
            if key == "control" && case.get(key).is_none() {
                continue;
            }
            let text = case[key]
                .as_str()
                .ok_or_else(|| format!("{id}: invalid {key}"))?;
            writeln!(input, "{id}-{key} {value} {}", STANDARD.encode(text))
                .map_err(|error| format!("writing {id}-{key}: {error}"))?;
        }
    }
    Ok(())
}

pub fn run(
    backend: &str,
    suite: &[Value],
    compiler: Option<&Path>,
    jdk: Option<&Path>,
    classpath: Option<&OsStr>,
    work: &Path,
) -> Result<(), String> {
    let adapters = Path::new(env!("CARGO_MANIFEST_DIR"));
    // A file avoids blocking on a full stdin pipe before starting the timeout.
    let mut input = tempfile::tempfile_in(work).map_err(|e| format!("guest input: {e}"))?;
    let mut guest = match backend {
        "java" | "graal" => {
            let jdk = jdk
                .filter(|path| !path.as_os_str().is_empty())
                .ok_or("supply JAVA_HOME or --jdk")?;
            let cp = classpath
                .filter(|cp| !cp.is_empty())
                .ok_or("supply --classpath")?;
            let runtime_cp =
                env::join_paths(std::iter::once(work.to_path_buf()).chain(env::split_paths(cp)))
                    .map_err(|error| format!("invalid JVM classpath: {error}"))?;
            java_lines(&mut input, suite)?;
            execute(
                Command::new(jdk.join("bin/javac"))
                    .args(["-proc:none", "-cp"])
                    .arg(cp)
                    .arg("-d")
                    .arg(work)
                    .arg(adapters.join("NamedLineRun.java")),
                MIN_TIMEOUT,
            )?;
            let mut java = Command::new(jdk.join("bin/java"));
            java.args(["--enable-native-access=ALL-UNNAMED", "-cp"])
                .arg(runtime_cp)
                .arg("dev.oreslang.NamedLineRun");
            java
        }
        "js" | "rs" => {
            let compiler = compiler
                .ok_or("supply --compiler")?
                .canonicalize()
                .map_err(|error| format!("resolving --compiler: {error}"))?;
            serde_json::to_writer(&mut input, suite).map_err(|e| format!("guest JSON: {e}"))?;
            let mut node = Command::new("node");
            node.arg(adapters.join("guest.mjs"))
                .arg(backend)
                .arg(compiler)
                .arg(work);
            node
        }
        _ => return Err(format!("unsupported guest backend: {backend}")),
    };
    input
        .rewind()
        .map_err(|e| format!("rewinding guest input: {e}"))?;
    execute(guest.stdin(input), MIN_TIMEOUT.max(suite.len() as u64))
}

#[cfg(test)]
mod tests {
    use super::java_lines;
    use serde_json::json;

    #[test]
    fn jvm_protocol_preserves_controls_diagnostics_and_utf8() -> Result<(), String> {
        let cases = [
            json!({"id":"a","source":"é\n","control":"b","expected":{"decimal":"42"}}),
            json!({"id":"b","source":"c","expected":{"code":"E_NAMED_MISSING"}}),
            json!({"id":"c","source":"d","expected":{"kind":"semantic-or-syntax-rejection"}}),
        ];
        let mut lines = Vec::new();
        java_lines(&mut lines, &cases)?;
        assert_eq!(
            lines,
            b"a-source 42 w6kK\na-control 42 Yg==\nb-source E_NAMED_MISSING Yw==\nc-source reject ZA==\n"
        );
        Ok(())
    }
}
