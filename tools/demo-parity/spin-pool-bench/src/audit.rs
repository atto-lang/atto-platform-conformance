//! Verify previously archived receipts without starting a guest or client.
use super::*;

fn trial(dir: &Path, cfg: &Value) -> Result<Value> {
    ensure!(
        &read(&dir.join("inputs.json"))? == cfg,
        "input revision or binary changed"
    );
    let s = read(&dir.join("summary.json"))?;
    let backend = s["backend"].as_str().context("missing backend")?;
    let build = &cfg["builds"][backend];
    ensure!(
        BACKENDS.contains(&backend) && s["guest_exit"] == 0 && s["status"] == "PASS",
        "incomplete trial"
    );
    ensure!(
        s["binary_sha256"] == build["sha256"] && s["client_sha256"] == cfg["client"]["sha256"],
        "unbound guest or client"
    );
    for (k, v) in [
        ("compiler_commit", build),
        ("runtime_commit", build),
        ("demo_commit", cfg),
    ] {
        check_revision(&v[k])?;
        ensure!(s[k] == v[k], "revision mismatch for {k}");
    }
    let wire = read(&dir.join("client.stdout"))?;
    let ms = wire["measurement_ms"]
        .as_u64()
        .context("missing duration")?;
    let warmup = wire["warmup_ms"].as_u64().context("missing warmup")?;
    ensure!(ms > 0 && wire == s["client"], "client receipt mismatch");
    let verified = evidence::load(&wire, warmup, ms)?;
    let n = wire["shared"]["measured_completed"]
        .as_u64()
        .unwrap()
        .checked_add(wire["isolated"]["measured_completed"].as_u64().unwrap())
        .context("total overflow")?;
    let rps = n as f64 * 1000. / ms as f64;
    ensure!(
        s["aggregate_requests_per_second"] == rps,
        "throughput mismatch"
    );
    let stats = read(&dir.join("resources.json"))?;
    let anchor = wire["measurement_start_unix_ns"]
        .as_u64()
        .context("missing timing anchor")?;
    measure::replay(&stats, anchor, ms)?;
    let cpu = stats["observed"]["guest_cores"]
        .as_f64()
        .map(|cores| cores * 1e6 / rps);
    ensure!(
        stats["observed"] == s["measured"]
            && stats["peak_rss_bytes_sampled"] == s["peak_rss_bytes_sampled"]
            && s["cpu_us_per_response"] == json!(cpu),
        "measurement mismatch"
    );
    let text = fs::read_to_string(dir.join("guest.stdout"))?;
    let port = text
        .lines()
        .next()
        .context("missing port")?
        .parse::<u16>()?;
    ensure!(
        port != 0 && evidence::counters(&text, port, verified)? == s["guest"],
        "guest receipt mismatch"
    );
    for name in ["guest", "client"] {
        ensure!(
            fs::metadata(dir.join(format!("{name}.stderr")))?.len() == 0,
            "unexpected {name} stderr"
        );
    }
    let sched = read(&dir.join("scheduler.json"))?;
    ensure!(
        sched == s["scheduler_receipt"],
        "scheduler receipt mismatch"
    );
    let mut caps = [0; 3];
    for (cap, name) in caps.iter_mut().zip(["control", "shared", "isolated"]) {
        *cap = s["configured"][name].as_u64().context("missing cap")?;
        ensure!((2..=5).contains(cap), "invalid cap");
    }
    topology::validate(backend, caps, verified, &sched)?;
    Ok(s)
}

pub fn verify(dir: &Path) -> Result<()> {
    let plan = dir.join("plan.json");
    if !plan.exists() {
        let cfg = read(&dir.join("inputs.json"))?;
        verify_inputs(
            &cfg,
            &[read(&dir.join("summary.json"))?["backend"]
                .as_str()
                .context("missing backend")?],
        )?;
        let s = trial(dir, &cfg)?;
        println!(
            "PASS {} {} replies",
            s["backend"],
            s["guest"]["accepted"].as_u64().unwrap() - 1
        );
        return Ok(());
    }
    let meta = read(&plan)?;
    let cfg = &meta["inputs"];
    verify_inputs(cfg, &BACKENDS)?;
    let jobs = grid::plan(meta["seed"].as_u64().context("missing seed")?);
    ensure!(
        meta["plan"] == json!(jobs),
        "grid order or coverage changed"
    );
    let report = fs::read_to_string(dir.join("results.jsonl"))?;
    ensure!(report.lines().count() == jobs.len(), "incomplete grid");
    let mut failed = 0;
    for (line, (backend, [c, s, i])) in report.lines().zip(jobs) {
        let entry: Value = serde_json::from_str(line)?;
        let name = format!("{backend}-{c}{s}{i}");
        ensure!(entry["name"] == name, "unexpected trial order");
        if entry["status"] == "FAILED" {
            eprintln!("FAILED {name} {}", entry["error"]);
            failed += 1;
            continue;
        }
        let v = trial(&dir.join(&name), cfg).with_context(|| name.clone())?;
        ensure!(
            v["backend"] == backend
                && v["configured"] == json!({"control":c,"shared":s,"isolated":i})
                && v["client"]["warmup_ms"] == meta["warmup_ms"]
                && v["client"]["measurement_ms"] == meta["measured_ms"]
                && entry["status"] == "PASS"
                && entry["measured"] == v["measured"]
                && entry["rps"] == v["aggregate_requests_per_second"]
                && entry["verified"] == v["guest"]["accepted"].as_u64().unwrap() - 1,
            "inconsistent row {name}"
        );
    }
    ensure!(failed == 0, "{failed} failed trials remain");
    println!("PASS 256 trials");
    Ok(())
}
fn verify_inputs(cfg: &Value, backends: &[&str]) -> Result<()> {
    pinned(&cfg["client"])?;
    for &backend in backends {
        pinned(&cfg["builds"][backend])?;
        if backend == "java" {
            pinned(&cfg["builds"][backend]["carrier_library"])?;
        }
    }
    Ok(())
}
