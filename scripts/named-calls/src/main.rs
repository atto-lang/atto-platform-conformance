use clap::{ArgGroup, Parser, ValueEnum};
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::{Command, ExitCode, ExitStatus};
use std::time::Duration;
use wait_timeout::ChildExt;

mod cases;
mod guests;
mod native;

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
enum Backend {
    Llvm,
    Cranelift,
    Js,
    Rs,
    Java,
    Graal,
}

impl Backend {
    fn name(self) -> &'static str {
        match self {
            Self::Llvm => "llvm",
            Self::Cranelift => "cranelift",
            Self::Js => "js",
            Self::Rs => "rs",
            Self::Java => "java",
            Self::Graal => "graal",
        }
    }
}

/// Compile and run trusted named call programs with a local Atto compiler.
#[derive(Parser)]
#[command(group(ArgGroup::new("profile").args(PROFILES)))]
struct Options {
    /// Omit only with --dump.
    #[arg(required_unless_present = "dump")]
    backend: Option<Backend>,
    /// Path to the compiler binary, or the JavaScript repository root.
    #[arg(long)]
    compiler: Option<PathBuf>,
    /// LLVM src/main/cpp/oreslang/runtime directory.
    #[arg(long)]
    runtime: Option<PathBuf>,
    #[arg(long, default_value = "clang")]
    cc: PathBuf,
    /// JDK root. Falls back to JAVA_HOME.
    #[arg(long)]
    jdk: Option<PathBuf>,
    #[arg(long)]
    classpath: Option<OsString>,
    /// Compare with another native compiler build without linking or running.
    #[arg(long, conflicts_with = "dump")]
    compare: Option<PathBuf>,
    /// Write the generated JSON array without invoking a compiler.
    #[arg(long)]
    dump: bool,
    /// Zero-based INDEX/COUNT selecting a round-robin subset.
    #[arg(long, value_parser = parse_shard)]
    shard: Option<(usize, usize)>,
    /// All eight shared profiles, with profile-qualified case IDs.
    #[arg(long)]
    shared: bool,
    /// The 194 base programs plus four-parameter calls.
    #[arg(long)]
    expanded: bool,
    #[arg(long)]
    contexts: bool,
    #[arg(long)]
    inference: bool,
    #[arg(long)]
    dispatch: bool,
    #[arg(long)]
    inheritance: bool,
    #[arg(long)]
    diagnostics: bool,
    #[arg(long)]
    defaults: bool,
    #[arg(long)]
    expressions: bool,
    #[arg(long)]
    bindings: bool,
    #[arg(long)]
    constructors: bool,
    #[arg(long)]
    methods: bool,
}

const PROFILES: [&str; 12] = [
    "shared",
    "expanded",
    "contexts",
    "inference",
    "dispatch",
    "inheritance",
    "diagnostics",
    "defaults",
    "expressions",
    "bindings",
    "constructors",
    "methods",
];

fn parse_shard(text: &str) -> Result<(usize, usize), String> {
    let error = "expected INDEX/COUNT with 0 <= INDEX < COUNT";
    let (a, b) = text.split_once('/').ok_or(error)?;
    let i: usize = a.parse().map_err(|_| error)?;
    let n: usize = b.parse().map_err(|_| error)?;
    if i >= n {
        return Err(error.into());
    }
    Ok((i, n))
}

fn run_child(command: &mut Command, seconds: u64) -> Result<ExitStatus, String> {
    let program = command.get_program().to_string_lossy().into_owned();
    let mut child = command
        .spawn()
        .map_err(|e| format!("starting {program}: {e}"))?;
    let failure = match child.wait_timeout(Duration::from_secs(seconds)) {
        Ok(Some(status)) => return Ok(status),
        Ok(None) => format!("{program} timed out after {seconds}s"),
        Err(e) => format!("waiting for {program}: {e}"),
    };
    let _ = child.kill();
    let _ = child.wait();
    Err(failure)
}

fn run() -> Result<(), String> {
    use clap::{CommandFactory, FromArgMatches};
    let matches = Options::command().get_matches();
    let profile = PROFILES
        .into_iter()
        .find(|p| matches.get_flag(p))
        .unwrap_or("base");
    let options = Options::from_arg_matches(&matches).map_err(|e| e.to_string())?;
    let mut suite = cases::generate(profile);
    if let Some((index, count)) = options.shard {
        if count > suite.len() {
            return Err("shard count exceeds the number of cases".into());
        }
        suite = suite.into_iter().skip(index).step_by(count).collect();
    }
    if suite.is_empty() {
        return Err("no cases selected".into());
    }
    if options.dump {
        serde_json::to_writer(std::io::stdout().lock(), &suite).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let backend = options.backend.ok_or("missing backend")?;
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let work = dir.path().canonicalize().map_err(|e| e.to_string())?;
    match backend {
        Backend::Llvm | Backend::Cranelift => {
            native::run(&options, &suite, &work)?;
        }
        _ => {
            if options.compare.is_some() {
                return Err("--compare requires a native backend".into());
            }
            let jdk = options
                .jdk
                .or_else(|| std::env::var_os("JAVA_HOME").map(PathBuf::from));
            guests::run(
                backend.name(),
                &suite,
                options.compiler.as_deref(),
                jdk.as_deref(),
                options.classpath.as_deref(),
                &work,
            )?;
        }
    }
    let controls = suite.iter().filter(|c| c.get("control").is_some()).count();
    let action = if options.compare.is_some() {
        "compared"
    } else {
        "passed"
    };
    println!(
        "{} {action} {} cases including {controls} paired controls",
        backend.name(),
        suite.len()
    );
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shard_requires_a_nonempty_valid_range() {
        assert_eq!(parse_shard("0/12"), Ok((0, 12)));
        for value in ["0/0", "-1/2", "1/1", "2/1", "a/b", "1/2/3"] {
            assert!(parse_shard(value).is_err());
        }
    }

    #[test]
    fn selecting_multiple_profiles_is_an_error() {
        assert!(Options::try_parse_from(["matrix", "js", "--shared", "--methods"]).is_err());
    }
}
