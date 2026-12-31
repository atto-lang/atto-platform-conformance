use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};

pub fn load(client: &Value, warmup: u64, ms: u64) -> Result<[u64; 2]> {
    ensure!(
        client["warmup_ms"] == warmup
            && client["measurement_ms"] == ms
            && client["clients_per_route"] == 16
            && client["failures"] == 0
            && client["retries"] == 0,
        "client settings or failures"
    );
    let mut verified = [0; 2];
    for (i, name) in ["shared", "isolated"].iter().enumerate() {
        let r = &client[name];
        let count = |k: &str| r[k].as_u64().with_context(|| format!("{name} invalid {k}"));
        let metric = |k: &str| {
            r[k].as_f64()
                .filter(|v| v.is_finite() && *v >= 0.)
                .with_context(|| format!("{name} invalid {k}"))
        };
        let done = count("measured_completed")?;
        let drain = count("drained_after_deadline")?;
        let samples = count("latency_samples")?;
        verified[i] = count("verified_total")?;
        ensure!(
            done > 0
                && drain <= 16
                && done.checked_add(drain) == Some(samples)
                && samples.checked_add(count("warmup_requests")?) == Some(verified[i]),
            "{name} inconsistent counts"
        );
        let bins = r["completed_by_second"]
            .as_array()
            .context("missing timeline")?;
        ensure!(
            bins.len() as u64 == ms.div_ceil(1000)
                && bins
                    .iter()
                    .try_fold(0u64, |n, v| n.checked_add(v.as_u64()?))
                    == Some(done),
            "{name} inconsistent timeline"
        );
        ensure!(
            metric("p50_ms")? <= metric("p95_ms")?
                && metric("p95_ms")? <= metric("p99_ms")?
                && metric("p99_ms")? <= metric("p999_ms")?
                && (metric("requests_per_second")? - done as f64 * 1000. / ms as f64).abs() < 0.001,
            "{name} inconsistent latency or rate"
        );
    }
    Ok(verified)
}

pub fn counters(text: &str, port: u16, verified: [u64; 2]) -> Result<Value> {
    let lines: Vec<_> = text.lines().collect();
    ensure!(
        lines.len() == 17
            && lines[0] == port.to_string()
            && lines[1] == "POOL_COUNTERS"
            && lines[8] == "POOL_ROUTE_COUNTERS_V1",
        "invalid guest output"
    );
    let parse = |l: &&str| l.parse::<u64>();
    let values = lines[9..]
        .iter()
        .map(parse)
        .collect::<Result<Vec<_>, _>>()?;
    let aggregate = lines[2..8]
        .iter()
        .map(parse)
        .collect::<Result<Vec<_>, _>>()?;
    let total = verified[0]
        .checked_add(verified[1])
        .and_then(|v| v.checked_add(1))
        .context("request overflow")?;
    for (row, &n) in [&values[..2], &values[2..4]].into_iter().zip(&verified) {
        ensure!(
            (1..=100).contains(&row[0]) && row[0].checked_add(row[1]) == Some(n),
            "actor reuse mismatch"
        );
    }
    ensure!(
        values[4..] == [total, total, 0, 0]
            && aggregate
                == [
                    values[0] + values[2],
                    values[1] + values[3],
                    total,
                    total,
                    0,
                    0
                ],
        "lost requests or incomplete stop"
    );
    Ok(
        json!({"shared_created":values[0],"shared_reused":values[1],"isolated_created":values[2],
        "isolated_reused":values[3],"accepted":total,"completed":total,"rejected":0,"active":0}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_wire_counts_and_interval_totals() {
        let r = json!({"warmup_requests":7,"measured_completed":20,"drained_after_deadline":1,
            "verified_total":28,"latency_samples":21,"requests_per_second":10,
            "completed_by_second":[0,20],"p50_ms":1,"p95_ms":2,"p99_ms":3,"p999_ms":4});
        let wire = json!({"clients_per_route":16,"warmup_ms":500,"measurement_ms":2000,
            "shared":r,"isolated":r,"failures":0,"retries":0});
        assert_eq!(load(&wire, 500, 2000).unwrap(), [28; 2]);
        for bad in [
            json!([20]),
            json!([10, 9]),
            json!([false, 20]),
            json!([10.5, 9.5]),
            json!([u64::MAX, 21]),
        ] {
            let mut w = wire.clone();
            w["isolated"]["completed_by_second"] = bad;
            assert!(load(&w, 500, 2000).is_err());
        }
        for (key, v) in [
            ("p99_ms", 1),
            ("verified_total", 20),
            ("requests_per_second", 11),
            ("drained_after_deadline", 17),
            ("latency_samples", 22),
        ] {
            let mut w = wire.clone();
            w["shared"][key] = json!(v);
            assert!(load(&w, 500, 2000).is_err());
        }
        let mut w = wire;
        w["retries"] = json!(1);
        assert!(load(&w, 500, 2000).is_err());
    }

    #[test]
    fn only_stop_is_extra_and_route_counts_are_independent() {
        let text="5000\nPOOL_COUNTERS\n4\n50\n55\n55\n0\n0\nPOOL_ROUTE_COUNTERS_V1\n2\n26\n2\n24\n55\n55\n0\n0\n";
        assert_eq!(counters(text, 5000, [28, 26]).unwrap()["accepted"], 55);
        assert!(counters(text, 5000, [26, 28]).is_err());
        assert!(counters(text, 5001, [28, 26]).is_err());
        for bad in [
            text.replace("55", "54"),
            text.replace("26", "27"),
            text.replace("50", "51"),
            text.replace("0\n0\n", "1\n0\n"),
            format!("{text}stale\n"),
        ] {
            assert!(counters(&bad, 5000, [28, 26]).is_err());
        }
    }
}
