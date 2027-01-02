//! AOT Spin benchmark. Controller, load generator and guest live in separate processes.
mod audit;
mod evidence;
mod grid;
mod measure;
mod topology;

use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{Read, Write},
    net::TcpStream,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const BACKENDS: [&str; 4] = ["java", "net", "llvm", "cranelift"];
fn read(p: &Path) -> Result<Value> {
    Ok(serde_json::from_slice(&fs::read(p)?)?)
}
fn save(p: &Path, v: &Value) -> Result<()> {
    Ok(fs::write(p, serde_json::to_vec_pretty(v)?)?)
}
fn pinned(rec: &Value) -> Result<PathBuf> {
    let path = PathBuf::from(rec["path"].as_str().context("missing binary path")?);
    ensure!(path.is_absolute(), "expected an absolute path");
    let mut sha = Sha256::new();
    std::io::copy(
        &mut File::open(&path).with_context(|| path.display().to_string())?,
        &mut sha,
    )?;
    ensure!(
        rec["sha256"] == format!("{:x}", sha.finalize()),
        "hash mismatch for {}",
        path.display()
    );
    Ok(path)
}

struct Owned(Child);
impl Drop for Owned {
    fn drop(&mut self) {
        if !matches!(self.0.try_wait(), Ok(Some(_))) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}
fn launch(mut cmd: Command, dir: &Path, name: &str) -> Result<Owned> {
    let file = |suffix: &str| File::create_new(dir.join(format!("{name}.{suffix}")));
    Ok(Owned(
        cmd.stdin(Stdio::null())
            .stdout(file("stdout")?)
            .stderr(file("stderr")?)
            .spawn()?,
    ))
}
fn port(guest: &mut Child, path: &Path) -> Result<u16> {
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(30) {
        if let Some((first, _)) = fs::read_to_string(path)?.split_once('\n') {
            let n = first.trim().parse::<u16>()?;
            ensure!(n > 0, "invalid port");
            return Ok(n);
        }
        ensure!(guest.try_wait()?.is_none(), "guest exited before listening");
        thread::sleep(Duration::from_millis(10));
    }
    bail!("no listener announcement")
}
fn stop(port: u16) -> Result<()> {
    let timeout = Duration::from_secs(15);
    let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), timeout)?;
    s.set_write_timeout(Some(timeout))?;
    s.set_read_timeout(Some(timeout))?;
    s.write_all(b"GET /__stop HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
    let mut response = String::new();
    s.take(16385).read_to_string(&mut response)?;
    let (header, body) = response
        .split_once("\r\n\r\n")
        .context("missing stop response")?;
    ensure!(
        response.len() <= 16384 && header.starts_with("HTTP/1.1 200 ") && body == "stop",
        "invalid stop reply"
    );
    Ok(())
}
fn check_revision(v: &Value) -> Result<()> {
    let rev = v.as_str().context("missing revision")?;
    ensure!(
        rev.len() == 40
            && rev
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
        "invalid revision"
    );
    Ok(())
}

// On macOS proc_pidinfo can report ESRCH shortly before waitpid sees
// the exit. A missing final observation is only acceptable for this exact
// client after a successful exit. Other observation errors are fatal.
fn reap_after_last_sample(
    client: &mut Child,
    deadline: Instant,
    error: anyhow::Error,
) -> Result<()> {
    if !error.is::<measure::ClientGone>() {
        return Err(error);
    }
    let until = deadline.min(Instant::now() + Duration::from_secs(1));
    while Instant::now() < until {
        if let Some(status) = client.try_wait()? {
            ensure!(status.success(), "client failed {status}");
            return Ok(());
        }
        thread::sleep(Duration::from_millis(5));
    }
    Err(error)
}

fn run(
    inputs: &Value,
    dir: &Path,
    backend: &str,
    caps: [u64; 3],
    warmup: u64,
    ms: u64,
) -> Result<Value> {
    ensure!(
        BACKENDS.contains(&backend) && ms > 0 && ms <= 86_400_000 && warmup <= 86_400_000,
        "invalid trial parameters"
    );
    let [control, shared, isolated] = caps;
    ensure!(
        caps.iter().all(|n| (2..=5).contains(n)),
        "worker count outside 2..5"
    );
    let build = &inputs["builds"][backend];
    let loader = &inputs["client"];
    for rev in [
        &inputs["demo_commit"],
        &build["runtime_commit"],
        &build["compiler_commit"],
    ] {
        check_revision(rev)?;
    }
    let binary = pinned(build)?;
    let client = pinned(loader)?;
    fs::create_dir(dir)?;
    let dir = dir.canonicalize()?;
    save(&dir.join("inputs.json"), inputs)?;
    let receipt = dir.join("scheduler.json");
    let mut server = Command::new(binary);
    server
        .env_remove("ATTO_ROOT_CARRIERS")
        .env("ATTO_CONTROL_CARRIERS", control.to_string())
        .env("ATTO_SHARED_CARRIERS", shared.to_string())
        .env("ATTO_ISOLATED_CARRIERS", isolated.to_string())
        .env("ATTO_SCHEDULER_RECEIPT", &receipt);
    if backend == "java" {
        let carrier = pinned(&build["carrier_library"])?;
        server
            .arg(format!("-Dores.thread.native.path={}", carrier.display()))
            .arg("--allow-net=127.0.0.1:0");
    } else {
        ensure!(
            build.get("carrier_library").is_none(),
            "unexpected carrier library"
        );
        if backend != "net" {
            server.args(["0", "512", &control.to_string()]);
        }
        server.arg("--allow-net-listen=127.0.0.1:0");
    }
    let begin = Instant::now();
    let mut guest = launch(server, &dir, "guest")?;
    let log = dir.join("guest.stdout");
    let port = port(&mut guest.0, &log)?;
    let startup = begin.elapsed().as_secs_f64();
    let mut load = Command::new(client);
    load.args([
        port.to_string(),
        "16".to_string(),
        warmup.to_string(),
        ms.to_string(),
    ]);
    let wall = || -> Result<u64> {
        Ok(SystemTime::now()
            .duration_since(UNIX_EPOCH)?
            .as_nanos()
            .try_into()?)
    };
    let first = wall()?;
    let mut worker = launch(load, &dir, "client")?;
    let deadline = Instant::now() + Duration::from_millis(warmup + ms + 35000);
    let mut samples = vec![];
    loop {
        ensure!(Instant::now() < deadline, "HTTP load timeout");
        if let Some(status) = worker.0.try_wait()? {
            ensure!(status.success(), "client failed {status}");
            break;
        }
        ensure!(guest.0.try_wait()?.is_none(), "guest exited under load");
        match measure::sample(guest.0.id(), worker.0.id()) {
            Ok(sample) => samples.push(sample),
            Err(e) => {
                reap_after_last_sample(&mut worker.0, deadline, e)?;
                break;
            }
        }
        thread::sleep(Duration::from_millis(100));
    }
    let last = wall()?;
    stop(port)?;
    let start_stop = Instant::now();
    let exit = loop {
        if let Some(status) = guest.0.try_wait()? {
            break status;
        }
        ensure!(
            start_stop.elapsed() < Duration::from_secs(20),
            "guest retirement timeout"
        );
        thread::sleep(Duration::from_millis(10));
    };
    ensure!(exit.success(), "guest failed at retirement {exit}");
    for name in ["guest", "client"] {
        ensure!(
            fs::metadata(dir.join(format!("{name}.stderr")))?.len() == 0,
            "unexpected {name} stderr"
        );
    }
    let wire = read(&dir.join("client.stdout"))?;
    let verified = evidence::load(&wire, warmup, ms)?;
    let start = wire["measurement_start_unix_ns"]
        .as_u64()
        .context("missing timing anchor")?;
    ensure!(
        start >= first + warmup * 1_000_000
            && start.checked_add(ms * 1_000_000).context("time overflow")? <= last,
        "timing outside load process"
    );
    let stats = measure::summary(&samples, start, ms)?;
    save(&dir.join("resources.json"), &stats)?;
    let guest = evidence::counters(&fs::read_to_string(log)?, port, verified)?;
    let sched = read(&receipt)?;
    topology::validate(backend, caps, verified, &sched)?;
    pinned(build)?;
    pinned(loader)?;
    if backend == "java" {
        pinned(&build["carrier_library"])?;
    }
    let completed = wire["shared"]["measured_completed"].as_u64().unwrap()
        + wire["isolated"]["measured_completed"].as_u64().unwrap();
    let rate = completed as f64 * 1000.0 / ms as f64;
    let summary = json!({"status":"PASS","backend":backend,"configured":{"control":control,"shared":shared,"isolated":isolated},
        "compiler_commit":build["compiler_commit"],"runtime_commit":build["runtime_commit"],"demo_commit":inputs["demo_commit"],
        "binary_sha256":build["sha256"],"client_sha256":loader["sha256"],"startup_s":startup,
        "aggregate_requests_per_second":rate,"measured":stats["observed"],"peak_rss_bytes_sampled":stats["peak_rss_bytes_sampled"],
        "cpu_us_per_response":stats["observed"]["guest_cores"].as_f64().map(|cores|cores*1e6/rate),
        "client":wire,"guest":guest,"guest_exit":0,"scheduler_receipt":sched});
    save(&dir.join("summary.json"), &summary)?;
    Ok(summary)
}

fn main() -> Result<()> {
    let args: Vec<_> = env::args().collect();
    if args.len() == 3 && args[1] == "audit" {
        return audit::verify(Path::new(&args[2]));
    }
    ensure!(
        args.len() == 7,
        "usage: spin-pool-bench INPUTS OUTPUT (BACKEND PROFILE | grid SEED) WARMUP_MS MEASURED_MS"
    );
    let cfg = read(Path::new(&args[1]))?;
    if args[3] == "grid" {
        return grid::sweep(
            &cfg,
            Path::new(&args[2]),
            args[4].parse()?,
            args[5].parse()?,
            args[6].parse()?,
        );
    }
    let profile = &args[4];
    ensure!(
        profile.len() == 3 && profile.bytes().all(|c| (b'2'..=b'5').contains(&c)),
        "expected 2..5 for each domain"
    );
    let caps = std::array::from_fn(|i| (profile.as_bytes()[i] - b'0') as u64);
    let result = run(
        &cfg,
        Path::new(&args[2]),
        &args[3],
        caps,
        args[5].parse()?,
        args[6].parse()?,
    )?;
    println!(
        "{} {} PASS {} req/s {}",
        args[3], profile, result["aggregate_requests_per_second"], result["measured"]
    );
    Ok(())
}

#[test]
fn final_observation_still_requires_a_successful_child_exit() {
    let end = || Instant::now() + Duration::from_secs(2);
    let mut ok = Owned(Command::new("sleep").arg("0.02").spawn().unwrap());
    reap_after_last_sample(&mut ok.0, end(), measure::ClientGone.into()).unwrap();
    assert!(reap_after_last_sample(&mut ok.0, end(), anyhow::anyhow!("counter error")).is_err());
    let mut failure = Owned(Command::new("false").spawn().unwrap());
    assert!(reap_after_last_sample(&mut failure.0, end(), measure::ClientGone.into()).is_err());
    let mut live = Owned(Command::new("sleep").arg("5").spawn().unwrap());
    assert!(
        reap_after_last_sample(&mut live.0, Instant::now(), measure::ClientGone.into()).is_err()
    );
}

#[test]
fn rejects_stale_binary_and_missing_receipt() {
    let exe = env::current_exe().unwrap();
    assert!(pinned(&json!({"path":exe,"sha256":"0".repeat(64)})).is_err());
    assert!(read(&exe.join("missing.json")).is_err());
}
