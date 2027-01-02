use super::*;

pub(super) fn plan(seed: u64) -> Vec<(&'static str, [u64; 3])> {
    let mut jobs = Vec::new();
    for backend in BACKENDS {
        for control in 2..=5 {
            for shared in 2..=5 {
                for isolated in 2..=5 {
                    jobs.push((backend, [control, shared, isolated]));
                }
            }
        }
    }
    // Stable order across OS and toolchain versions, independent of a PRNG implementation.
    jobs.sort_by_cached_key(|(backend, [c, s, i])| {
        Sha256::digest(format!("{seed}:{backend}:{c}{s}{i}"))
    });
    jobs
}

pub fn sweep(inputs: &Value, out: &Path, seed: u64, warmup: u64, ms: u64) -> Result<()> {
    ensure!(
        inputs["builds"].as_object().is_some_and(|b| b.len() == 4),
        "grid needs four backends"
    );
    for backend in BACKENDS {
        pinned(&inputs["builds"][backend])?;
    }
    pinned(&inputs["builds"]["java"]["carrier_library"])?;
    pinned(&inputs["client"])?;
    let jobs = plan(seed);
    fs::create_dir(out)?;
    save(
        &out.join("plan.json"),
        &json!({"seed":seed,"inputs":inputs,"warmup_ms":warmup,"measured_ms":ms,"plan":jobs}),
    )?;
    let mut file = File::create_new(out.join("results.jsonl"))?;
    let mut failures = 0;
    for (backend, caps @ [c, s, i]) in jobs {
        let name = format!("{backend}-{c}{s}{i}");
        let row = match run(inputs, &out.join(&name), backend, caps, warmup, ms) {
            Ok(v) => json!({"name":name,"status":"PASS","rps":v["aggregate_requests_per_second"],
                "verified":v["guest"]["accepted"].as_u64().unwrap()-1,"measured":v["measured"]}),
            Err(e) => {
                failures += 1;
                json!({"name":name,"status":"FAILED","error":format!("{e:#}")})
            }
        };
        writeln!(file, "{row}")?;
        println!("{row}");
    }
    ensure!(failures == 0, "{failures} of 256 trials failed");
    Ok(())
}

#[test]
fn all_settings_once_per_backend() {
    let jobs = plan(1231);
    assert_eq!(jobs.len(), 256);
    assert_eq!(jobs, plan(1231));
    assert_ne!(jobs, plan(1232));
    assert_eq!(
        jobs.iter().collect::<std::collections::HashSet<_>>().len(),
        256
    );
    assert!(jobs
        .iter()
        .all(|(_, caps)| caps.iter().all(|c| (2..=5).contains(c))));
}
