//! Run real compiler CLIs in isolated packages. No third-party dependencies.
use std::{
    env, fs, io,
    path::{Path, PathBuf},
    process::{Command, ExitCode, Output},
    time::{SystemTime, UNIX_EPOCH},
};
const MAIN: &str = include_str!("main.atto");
const DEP: &str = include_str!("dep.atto");
const MANIFEST: &str =
    "schema_version = \"1\"\n[package]\nname = \"source_extensions\"\nversion = \"1.0.0\"\n";
#[derive(Debug, Clone, Copy)]
enum Want {
    Value(i32),
    Missing,
    Escape,
    Alias,
}
struct Case(&'static str, &'static str, bool, bool, Want);
fn cases(legacy: bool) -> Vec<Case> {
    use Want::*;
    let mut rows = vec![
        Case("explicit", "./dep.atto", true, false, Value(42)),
        Case("extensionless", "./dep", true, false, Value(42)),
        Case("single-quote", "./dep", true, false, Value(42)),
        Case("same-stem", "./dep", true, true, Value(42)),
        Case("same-stem-single", "./dep", true, true, Value(42)),
        Case("legacy-only", "./dep", false, true, Missing),
        Case("explicit-missing", "./dep.atto", false, true, Missing),
        Case("sibling-missing", "./absent", true, true, Missing),
        Case("parent-escape", "../outside.atto", true, false, Escape),
        Case("symlink-escape", "./outside.atto", true, false, Escape),
        Case("local-alias", "./alias.atto", true, false, Alias),
    ];
    if legacy {
        rows.push(Case("explicit-legacy", "./dep.ores", true, true, Value(7)));
    }
    rows
}
struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn stage(case: &Case, kind: &str) -> io::Result<Scratch> {
    let dir = env::temp_dir().join(format!(
        "atto-ext-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir(&dir)?;
    let cleanup = Scratch(dir);
    let p = cleanup.0.join("pkg");
    fs::create_dir(&p)?;
    // Forge currently takes the legacy project manifest. The Rust scalar CLI
    // accepts file arguments directly, outside its src/ project profile.
    match kind {
        "forge" => fs::write(p.join(".ores.pkg.toml"), MANIFEST)?,
        "rust" => (),
        _ => fs::write(p.join(".atto.pkg.toml"), MANIFEST)?,
    }
    let mut entry = MAIN.replace("./dep", case.1);
    if case.0.contains("single") {
        entry = entry.replace('"', "'");
    }
    fs::write(p.join("main.atto"), entry)?;
    if case.2 {
        fs::write(p.join("dep.atto"), DEP)?;
    }
    if case.3 {
        fs::write(p.join("dep.ores"), DEP.replace("42", "7"))?;
    }
    fs::write(cleanup.0.join("outside.atto"), DEP.replace("42", "9"))?;
    if case.0 == "symlink-escape" {
        std::os::unix::fs::symlink("../outside.atto", p.join("outside.atto"))?;
    }
    if case.0 == "local-alias" {
        std::os::unix::fs::symlink("dep.atto", p.join("alias.atto"))?;
    }
    Ok(cleanup)
}
#[derive(Debug, PartialEq)]
enum Seen {
    Value(i32),
    Reject(String),
    Broken(String),
}
fn first(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .lines()
        .next()
        .unwrap_or("")
        .chars()
        .take(250)
        .collect()
}
fn observed(output: Output, exit_value: bool, compiler: bool) -> Seen {
    let status = output.status.code();
    if exit_value && matches!(status, Some(42 | 7 | 9)) {
        return Seen::Value(status.unwrap());
    }
    if compiler && status == Some(1) && !output.stderr.is_empty() {
        return Seen::Reject(first(&output.stderr));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    if !exit_value && output.status.success() {
        if let Ok(value) = stdout.trim().parse() {
            return Seen::Value(value);
        }
    }
    Seen::Broken(format!(
        "{status:?} {} {}",
        first(&output.stderr),
        first(&output.stdout)
    ))
}
fn run(p: &Path, kind: &str, args: &[String]) -> io::Result<Seen> {
    let invoke = |exe: &str, arguments: &[&str]| {
        Command::new(exe)
            .args(arguments)
            .current_dir(p)
            .env_remove("ATTO_PATH")
            .env_remove("ORESLANG_PATH")
            .output()
    };
    let cli = &args[0];
    let built = match kind {
        "forge" => {
            return Ok(observed(
                invoke(cli, &["run-project-scalar-v1", ".", "+/main.atto"])?,
                false,
                true,
            ))
        }
        "cranelift" => return Ok(observed(invoke(cli, &["run", "main.atto"])?, false, true)),
        "java" | "graal" => {
            let mut flags: Vec<_> = args[1..].iter().map(String::as_str).collect();
            flags.push("main.atto");
            return Ok(observed(invoke(cli, &flags)?, true, true));
        }
        "llvm" | "rust" => invoke(cli, &["main.atto"])?,
        "js" => invoke(
            "node",
            &[cli, "--atto-scalar-v1", "main.atto", "--out=guest.mjs"],
        )?,
        "dotnet" => invoke(
            cli,
            &[
                &args[1],
                "compile-modules",
                "main.atto",
                "--root",
                ".",
                "--out",
                "OresGenerated.dll",
            ],
        )?,
        _ => unreachable!(),
    };
    if !built.status.success() {
        return Ok(observed(built, false, true));
    }
    let out = match kind {
        "llvm" => {
            fs::write(p.join("guest.ll"), built.stdout)?;
            let link = invoke("clang", &["-x", "ir", "guest.ll", "-o", "guest"])?;
            if !link.status.success() {
                return Ok(Seen::Broken(first(&link.stderr)));
            }
            return Ok(observed(invoke("./guest", &[])?, true, false));
        }
        "rust" => {
            fs::write(p.join("guest.wasm"), built.stdout)?;
            invoke("node",&["-e","WebAssembly.instantiate(require('fs').readFileSync('guest.wasm')).then(m=>console.log(String(m.instance.exports.main())))"])?
        }
        "js" => invoke(
            "node",
            &[
                "--input-type=module",
                "-e",
                "import {main} from './guest.mjs'; console.log(String(main()))",
            ],
        )?,
        "dotnet" => invoke(cli, &[&args[2], "OresGenerated.dll", "--print-result"])?,
        _ => unreachable!(),
    };
    Ok(observed(out, false, false))
}
fn conforms(want: Want, seen: &Seen) -> bool {
    match (want, seen) {
        (Want::Value(n), Seen::Value(v)) => n == *v,
        (Want::Alias, Seen::Value(42)) => true,
        (w, Seen::Reject(msg)) => {
            let symlink = msg.contains("symlinks forbidden")
                || msg == "oresnet: Symlink/reparse source paths are not admitted"
                || msg.contains("must be a regular non-symlink file");
            match w {
                Want::Missing => {
                    msg.contains("relative source file not found")
                        || msg == "oresnet: Source import is missing or not .atto/.ores"
                        || msg.contains("cannot resolve native import")
                        || msg.contains("filesystem import")
                            && msg.ends_with("does not resolve to a file")
                        || msg.contains("E_IMPORT: cannot load source")
                            && msg.ends_with(": NotFound")
                        || msg.contains("E_LINK_SOURCE_OPEN") && msg.contains("No such file")
                }
                Want::Escape => {
                    symlink
                        || msg.contains("escapes owning package")
                        || msg == "oresnet: Source import escapes explicit source roots"
                        || msg.contains("escapes physical package root")
                        || msg.contains("E_LINK_OUTSIDE_PACKAGE")
                        || msg.contains("E_IMPORT_PATH: import escapes project root")
                        || msg
                            .contains("E_IMPORT: cannot load source outside.atto: PermissionDenied")
                }
                Want::Alias => symlink,
                _ => false,
            }
        }
        _ => false,
    }
}
fn main() -> ExitCode {
    let mut args: Vec<_> = env::args().skip(1).collect();
    let legacy = args.first().is_some_and(|a| a == "--legacy");
    if legacy {
        args.remove(0);
    }
    let kind = args.first().map(String::as_str).unwrap_or("");
    let valid = match kind {
        "java" | "graal" => args.len() >= 2,
        "dotnet" => args.len() == 4,
        "rust" | "js" | "llvm" | "forge" | "cranelift" => args.len() == 2,
        _ => false,
    };
    if !valid {
        eprintln!("usage: matrix [--legacy] BACKEND ABSOLUTE_CLI [arguments]");
        return ExitCode::from(2);
    }
    let mut good = true;
    for case in cases(legacy) {
        let result =
            stage(&case, kind).and_then(|scratch| run(&scratch.0.join("pkg"), kind, &args[1..]));
        let (status, detail) = match result {
            Ok(seen) => (
                if conforms(case.4, &seen) {
                    "PASS"
                } else {
                    "FAIL"
                },
                format!("{seen:?}"),
            ),
            Err(err) => ("NOT_EXECUTED", err.to_string()),
        };
        println!("{kind}\t{}\t{status}\t{detail}", case.0);
        good &= status == "PASS";
    }
    if good {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn controlled_rejection() {
        for want in [Want::Missing, Want::Escape, Want::Alias] {
            for bad in [
                Seen::Reject("syntax error".into()),
                Seen::Broken("signal".into()),
                Seen::Value(7),
                Seen::Value(9),
            ] {
                assert!(!conforms(want, &bad));
            }
        }
        assert!(!conforms(
            Want::Escape,
            &Seen::Reject("relative source file not found".into())
        ));
        assert!(conforms(
            Want::Missing,
            &Seen::Reject("relative source file not found".into())
        ));
    }
    #[test]
    fn fixtures_do_not_leak() {
        for case in cases(true) {
            let s = stage(&case, "cranelift").unwrap();
            let p = s.0.join("pkg");
            assert_eq!(p.join("dep.atto").exists(), case.2);
            assert_eq!(p.join("dep.ores").exists(), case.3);
            if case.3 {
                assert!(fs::read_to_string(p.join("dep.ores"))
                    .unwrap()
                    .contains("return 7;"));
            }
            assert_eq!(
                fs::read_to_string(p.join("main.atto"))
                    .unwrap()
                    .contains('\''),
                case.0.contains("single")
            );
            drop(s);
            assert!(!p.exists());
        }
    }
}
