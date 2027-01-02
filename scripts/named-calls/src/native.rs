use crate::run_child;
use crate::{Backend, Options};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn message(e: std::io::Error) -> String {
    e.to_string()
}

fn checked(cmd: &mut Command) -> Result<(), String> {
    let status = run_child(cmd, 180)?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{cmd:?} exited with {status}"))
    }
}

fn build_runtime(opts: &Options, work: &Path) -> Result<Vec<PathBuf>, String> {
    let runtime = opts
        .runtime
        .as_ref()
        .ok_or("missing --runtime")?
        .canonicalize()
        .map_err(message)?;
    let include = runtime.ancestors().nth(2).ok_or("invalid runtime path")?;
    let entry = work.join("entry.c");
    fs::write(
        &entry,
        r#"#include <stdint.h>
#include <stdio.h>
extern int32_t oreslang_nominal_entry_v1(int64_t*);
int main(void) {
    int64_t result = 0;
    int rc = oreslang_nominal_entry_v1(&result);
    printf("%lld", (long long)result);
    return rc;
}
"#,
    )
    .map_err(message)?;
    let files = [
        entry,
        runtime.join("NativeRecordRegion.c"),
        runtime.join("NativeIntArrayRegion.c"),
        runtime.join("NativeStringRegion.c"),
    ];
    checked(
        Command::new(&opts.cc)
            .args(["-c", "-I"])
            .arg(include)
            .args(&files)
            .current_dir(work),
    )?;
    Ok(files
        .iter()
        .map(|p| work.join(p.file_name().unwrap()).with_extension("o"))
        .collect())
}

struct Native<'a> {
    llvm: bool,
    work: &'a Path,
    source: PathBuf,
    output: PathBuf,
}

impl Native<'_> {
    fn emit(&self, compiler: &Path, case: &Value) -> Result<Option<Vec<u8>>, String> {
        if self.output.exists() {
            fs::remove_file(&self.output).map_err(message)?;
        }
        // File-backed output keeps a large object from blocking the compiler on a full pipe.
        let stdout = self.work.join("compiler.stdout");
        let stderr = self.work.join("compiler.stderr");
        let mut cmd = Command::new(compiler);
        if self.llvm {
            cmd.arg("--emit-nominal-llvm-v1")
                .arg(&self.source)
                .arg("-o")
                .arg(&self.output);
        } else {
            cmd.arg("emit-hosted-nominal-object-v1").arg(&self.source);
        }
        cmd.stdout(File::create(&stdout).map_err(message)?)
            .stderr(File::create(&stderr).map_err(message)?)
            .stdin(Stdio::null());
        let status = run_child(&mut cmd, 60)?;
        let diagnostic = fs::read(&stderr).map_err(message)?;
        let text = String::from_utf8_lossy(&diagnostic);
        if case.get("control").is_none() {
            let code = case["expected"]["code"].as_str().unwrap_or("");
            if status.code().unwrap_or(0) <= 0
                || text.is_empty()
                || text.contains("panicked")
                || !text.contains(code)
                || self.output.exists()
                || fs::metadata(stdout).map_err(message)?.len() != 0
            {
                return Err(format!(
                    "{compiler:?} expected rejection {code} without output, got {status}: {text}"
                ));
            }
            return Ok(None);
        }
        if !status.success() {
            return Err(format!("{compiler:?} failed with {status}: {text}"));
        }
        if !self.llvm {
            fs::rename(stdout, &self.output).map_err(message)?;
        }
        let bytes = fs::read(&self.output).map_err(message)?;
        if bytes.is_empty() {
            return Err("empty compiler output".into());
        }
        Ok(Some(bytes))
    }

    fn execute(&self, opts: &Options, objects: &[PathBuf], case: &Value) -> Result<(), String> {
        let exe = self.work.join("guest");
        checked(
            Command::new(&opts.cc)
                .arg("-Wno-override-module")
                .arg(&self.output)
                .args(objects)
                .arg("-o")
                .arg(&exe),
        )?;
        let stdout = self.work.join("result");
        checked(Command::new(exe).stdout(File::create(&stdout).map_err(message)?))?;
        let result = fs::read_to_string(stdout).map_err(message)?;
        let expected = case["expected"]["decimal"]
            .as_str()
            .ok_or("missing expected result")?;
        if result != expected {
            return Err(format!("expected {expected}, got {result}"));
        }
        Ok(())
    }
}

pub fn run(opts: &Options, suite: &[Value], work: &Path) -> Result<(), String> {
    let compiler = opts
        .compiler
        .as_ref()
        .ok_or("missing --compiler")?
        .canonicalize()
        .map_err(message)?;
    let llvm = opts.backend == Some(Backend::Llvm);
    let native = Native {
        llvm,
        work,
        source: work.join("guest.atto"),
        output: work.join(if llvm { "guest.ll" } else { "guest.o" }),
    };
    let mut compilers = vec![compiler];
    let objects = if let Some(other) = &opts.compare {
        let other = other.canonicalize().map_err(message)?;
        if other == compilers[0] {
            return Err("supply two distinct compiler builds".into());
        }
        compilers.push(other);
        Vec::new()
    } else {
        build_runtime(opts, work)?
    };
    let mut digest = Sha256::new();
    for case in suite {
        let id = &case["id"];
        let mut original = None;
        for key in ["source", "control"] {
            let Some(text) = case.get(key).and_then(Value::as_str) else {
                if key == "source" {
                    return Err(format!("{id}: missing source"));
                }
                continue;
            };
            fs::write(&native.source, text).map_err(message)?;
            for compiler in &compilers {
                let Some(data) = native
                    .emit(compiler, case)
                    .map_err(|e| format!("{id} {key}: {e}"))?
                else {
                    continue;
                };
                if let Some(reference) = &original {
                    if reference != &data {
                        return Err(format!("{id} {key}: different output from {compiler:?}"));
                    }
                } else {
                    if opts.compare.is_some() {
                        digest.update(Sha256::digest(&data));
                    } else {
                        native
                            .execute(opts, &objects, case)
                            .map_err(|e| format!("{id}: {e}"))?;
                    }
                    original = Some(data);
                }
            }
        }
    }
    if opts.compare.is_some() {
        println!("outputDigest {:x}", digest.finalize());
    }
    Ok(())
}
