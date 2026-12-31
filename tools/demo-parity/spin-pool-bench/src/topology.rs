//! Validate physical scheduler topology and retirement against verified wire work.

use anyhow::{anyhow, ensure, Context, Result};
use serde_json::{Map, Value};
use std::collections::BTreeSet;

const DOMAINS: [&str; 3] = ["control", "shared", "isolated"];
type Record = Map<String, Value>;
type Ids = BTreeSet<u64>;

pub fn validate(backend: &str, caps: [u64; 3], verified: [u64; 2], receipt: &Value) -> Result<()> {
    ensure!(
        caps.iter().all(|cap| *cap > 0),
        "invalid physical pool caps"
    );
    let receipt = as_record(receipt)?;
    ensure!(boolean(receipt, "drained")?, "scheduler did not drain");
    match backend {
        "java" => validate_java(receipt, caps, verified),
        "net" | "llvm" | "cranelift" => validate_split(receipt, caps, verified, backend == "net"),
        _ => Err(anyhow!("unknown scheduler backend {backend}")),
    }
    .with_context(|| format!("{backend} scheduler topology"))
}

fn as_record(value: &Value) -> Result<&Record> {
    value
        .as_object()
        .context("expected a scheduler receipt object")
}

fn field<'a>(record: &'a Record, key: &str) -> Result<&'a Value> {
    record.get(key).with_context(|| format!("missing {key}"))
}

fn record<'a>(parent: &'a Record, key: &str) -> Result<&'a Record> {
    as_record(field(parent, key)?).with_context(|| key.to_owned())
}

fn array<'a>(parent: &'a Record, key: &str) -> Result<&'a [Value]> {
    field(parent, key)?
        .as_array()
        .map(Vec::as_slice)
        .with_context(|| format!("{key} must be an array"))
}

fn integer(value: &Value) -> Result<u64> {
    value.as_u64().context("expected an unsigned integer")
}

fn count(parent: &Record, key: &str) -> Result<u64> {
    integer(field(parent, key)?).with_context(|| key.to_owned())
}

fn boolean(parent: &Record, key: &str) -> Result<bool> {
    field(parent, key)?
        .as_bool()
        .with_context(|| format!("{key} must be a boolean"))
}

fn equals(parent: &Record, key: &str, expected: &str) -> Result<()> {
    ensure!(
        field(parent, key)?.as_str() == Some(expected),
        "{key} must be {expected}"
    );
    Ok(())
}

fn zero(parent: &Record, fields: &[&str]) -> Result<()> {
    for key in fields {
        ensure!(count(parent, key)? == 0, "{key} did not retire to zero");
    }
    Ok(())
}

fn null(parent: &Record, key: &str) -> Result<()> {
    ensure!(field(parent, key)?.is_null(), "{key} must be null");
    Ok(())
}

fn exact_keys(parent: &Record, names: &[&str]) -> Result<()> {
    ensure!(
        parent.len() == names.len() && names.iter().all(|name| parent.contains_key(*name)),
        "incorrect physical domain inventory"
    );
    Ok(())
}

fn counts(parent: &Record, expected: &[(&str, u64)]) -> Result<()> {
    ensure!(parent.len() == expected.len(), "incorrect domain counts");
    for &(name, expected) in expected {
        ensure!(count(parent, name)? == expected, "{name} cap mismatch");
    }
    Ok(())
}

fn pending(parent: &Record, required: &[&str]) -> Result<()> {
    zero(parent, required)?;
    for (key, value) in parent {
        ensure!(integer(value)? == 0, "residual {key}");
    }
    Ok(())
}

fn positive_id(value: &Value) -> Result<u64> {
    let id = integer(value)?;
    ensure!(id > 0, "invalid zero carrier identity");
    Ok(id)
}

fn identity_list(values: &[Value]) -> Result<Ids> {
    let mut ids = Ids::new();
    for value in values {
        ensure!(
            ids.insert(positive_id(value)?),
            "duplicate carrier identity"
        );
    }
    Ok(ids)
}

fn row_identities(workers: &[&Record], key: &str) -> Result<Ids> {
    let mut ids = Ids::new();
    for worker in workers {
        ensure!(
            ids.insert(positive_id(field(worker, key)?)?),
            "duplicate {key}"
        );
    }
    Ok(ids)
}

fn claim_ids(all: &mut Ids, local: &Ids) -> Result<()> {
    ensure!(all.is_disjoint(local), "overlapping physical identities");
    all.extend(local.iter().copied());
    Ok(())
}

fn rows<'a>(parent: &'a Record, key: &str) -> Result<Vec<&'a Record>> {
    array(parent, key)?.iter().map(as_record).collect()
}

fn carriers<'a>(
    pool: &'a Record,
    started: u64,
    ids: &mut Ids,
    os_ids: Option<&mut Ids>,
) -> Result<Vec<&'a Record>> {
    let workers = rows(pool, "carriers")?;
    let listed = identity_list(array(pool, "carrier_ids")?)?;
    let observed = row_identities(&workers, "id")?;
    ensure!(
        workers.len() as u64 == started && observed == listed,
        "missing or mismatched carrier observations"
    );
    claim_ids(ids, &observed)?;
    if let Some(os_ids) = os_ids {
        claim_ids(os_ids, &row_identities(&workers, "os_thread_id")?)?;
    }
    Ok(workers)
}

fn sum(values: &[u64]) -> Result<u64> {
    values.iter().try_fold(0_u64, |total, value| {
        total
            .checked_add(*value)
            .context("scheduler counter overflow")
    })
}

fn twice(value: u64) -> Result<u64> {
    value.checked_mul(2).context("scheduler counter overflow")
}

fn reconcile(pool: &Record, workers: &[&Record], keys: &[&str]) -> Result<()> {
    for key in keys {
        let total = workers.iter().try_fold(0_u64, |total, worker| {
            total
                .checked_add(count(worker, key)?)
                .with_context(|| format!("{key} counter overflow"))
        })?;
        ensure!(count(pool, key)? == total, "{key} activity mismatch");
    }
    Ok(())
}

fn activity(pool: &Record, workers: &[&Record], key: &str) -> Result<()> {
    for worker in workers {
        ensure!(count(worker, key)? > 0, "inactive carrier");
    }
    reconcile(pool, workers, &[key, "io_polls"])?;
    let peak = count(pool, "peak_running")?;
    ensure!(
        peak >= u64::from(!workers.is_empty()) && peak <= workers.len() as u64,
        "invalid peak physical concurrency"
    );
    zero(pool, &["rejected"])
}

fn validate_split(receipt: &Record, caps: [u64; 3], verified: [u64; 2], net: bool) -> Result<()> {
    equals(receipt, "topology", "split-control-shared-coarse-isolated")?;
    let expected = [
        ("control", caps[0]),
        ("shared", caps[1]),
        ("isolated", caps[2]),
    ];
    counts(record(receipt, "configured")?, &expected)?;
    counts(record(receipt, "started")?, &expected)?;
    let pools = record(receipt, "pools")?;
    exact_keys(pools, &DOMAINS)?;
    if net {
        validate_net_receipt(receipt, &expected)?;
    }

    let mut ids = Ids::new();
    let mut os_ids = Ids::new();
    for (index, (name, cap)) in expected.into_iter().enumerate() {
        let control = index == 0;
        let result = (|| -> Result<()> {
            let pool = record(pools, name)?;
            let workers = carriers(pool, cap, &mut ids, (!net).then_some(&mut os_ids))?;
            activity(pool, &workers, if net { "work_items" } else { "turns" })?;
            if net {
                validate_net_pool(pool, control)?;
                if !control {
                    ensure!(
                        count(pool, "actor_work_items")? >= verified[index - 1],
                        "missing verified actor work"
                    );
                }
            } else {
                let data = if control { 1 } else { verified[index - 1] };
                validate_native_pool(pool, &workers, index as u64 + 1, cap, data)?;
            }
            Ok(())
        })();
        result.with_context(|| format!("{name} pool"))?;
    }
    Ok(())
}

fn validate_native_pool(
    pool: &Record,
    workers: &[&Record],
    domain: u64,
    cap: u64,
    data: u64,
) -> Result<()> {
    let control = domain == 1;
    ensure!(
        (count(pool, "io_polls")? > 0) == control,
        "unexpected native reactor activity"
    );
    reconcile(
        pool,
        workers,
        &[
            "data_turns",
            "wake_turns",
            "control_turns",
            "timer_polls",
            "io_parks",
        ],
    )?;
    ensure!(
        count(pool, "domain")? == domain
            && count(pool, "configured")? == cap
            && count(pool, "started")? == cap,
        "incorrect native domain or carrier count"
    );
    zero(pool, &["abandoned", "pending_io", "pending_timers"])?;
    let turns = count(pool, "turns")?;
    let wakes = count(pool, "wake_turns")?;
    ensure!(
        count(pool, "data_turns")? == data
            && wakes > 0
            && (control || wakes == twice(data)?)
            && count(pool, "accepted")? == turns
            && count(pool, "completed")? == turns
            && sum(&[data, wakes, count(pool, "control_turns")?])? == turns,
        "inconsistent native work or retirement"
    );
    Ok(())
}

fn validate_net_receipt(receipt: &Record, expected: &[(&str, u64)]) -> Result<()> {
    equals(receipt, "carrier_id_kind", "managed_thread_id")?;
    zero(receipt, &["untrusted_started"])?;
    let startup = record(receipt, "startup_started")?;
    exact_keys(startup, &DOMAINS)?;
    for &(name, cap) in expected {
        ensure!(
            count(startup, name)? <= cap,
            "invalid {name} startup evidence"
        );
    }
    pending(
        record(receipt, "pending")?,
        &[
            "actors",
            "reactor_watches_and_timers",
            "actor_timer_watches_and_timers",
        ],
    )?;
    for key in [
        "detailed_metrics_captured",
        "completed",
        "runtime_disposed",
        "reactor_disposed",
        "actor_timer_reactors_disposed",
    ] {
        ensure!(boolean(receipt, key)?, "incomplete .NET retirement: {key}");
    }
    null(receipt, "reactor_failure")?;
    null(receipt, "retirement_failure")?;
    ensure!(
        count(receipt, "untrusted_configured")? > 0,
        "missing untrusted pool cap"
    );
    let untrusted = record(receipt, "untrusted_pool")?;
    ensure!(
        array(untrusted, "carrier_ids")?.is_empty() && array(untrusted, "carriers")?.is_empty(),
        "untrusted carrier activity"
    );
    null(untrusted, "owned_timer_reactor")?;
    zero(
        untrusted,
        &[
            "work_items",
            "host_work_items",
            "actor_work_items",
            "http_actor_wake_segments",
            "io_polls",
            "running",
            "queued",
            "faulted",
            "rejected",
            "steals",
            "peak_running",
        ],
    )
}

fn validate_net_pool(pool: &Record, control: bool) -> Result<()> {
    ensure!(
        !pool.contains_key("actor_wake_segments"),
        "obsolete .NET wake counter"
    );
    zero(pool, &["faulted", "queued", "running", "rejected"])?;
    count(pool, "steals")?;
    let host = count(pool, "host_work_items")?;
    let actor = count(pool, "actor_work_items")?;
    let wakes = count(pool, "http_actor_wake_segments")?;
    let work = count(pool, "work_items")?;
    let polls = count(pool, "io_polls")?;
    ensure!(
        if control {
            host == work && actor == 0 && wakes == 0 && polls > 0
        } else {
            actor == work && host == 0 && wakes > 0
        },
        "invalid .NET dispatch, HTTP wakes or reactor work"
    );
    let timer = field(pool, "owned_timer_reactor")?;
    if control {
        ensure!(timer.is_null(), "control cannot own an actor timer reactor");
    } else if timer.is_null() {
        ensure!(
            polls == 0,
            "actor pool polled without an owned timer reactor"
        );
    } else {
        let timer = as_record(timer)?;
        ensure!(
            boolean(timer, "disposed")?,
            "actor timer reactor still live"
        );
        zero(timer, &["pending"])?;
        null(timer, "failure")?;
    }
    Ok(())
}

fn validate_java(receipt: &Record, caps: [u64; 3], verified: [u64; 2]) -> Result<()> {
    equals(
        receipt,
        "topology",
        "split-root-control-shared-coarse-isolated",
    )?;
    equals(receipt, "carrier_id_kind", "jvm_platform_thread_id")?;
    ensure!(!boolean(receipt, "reactor_failed")?, "Java reactor failed");
    let expected = [
        ("root", 1),
        ("control", caps[0]),
        ("shared", caps[1]),
        ("isolated", caps[2]),
        ("untrusted", 2),
    ];
    let started = [
        ("root", 1),
        ("control", caps[0]),
        ("shared", caps[1]),
        ("isolated", caps[2]),
        ("untrusted", 0),
    ];
    counts(record(receipt, "configured")?, &expected)?;
    counts(record(receipt, "started")?, &started)?;
    pending(
        record(receipt, "pending")?,
        &[
            "actors",
            "reactor_watches",
            "reactor_timers",
            "reactor_commands",
            "reactor_instances",
        ],
    )?;
    let pools = record(receipt, "pools")?;
    exact_keys(
        pools,
        &["root", "control", "shared", "isolated", "untrusted"],
    )?;
    let mut ids = Ids::from([positive_id(field(receipt, "caller_thread_id")?)?]);
    let mut os_ids = Ids::new();
    for (name, started) in started {
        let result = (|| -> Result<()> {
            let pool = record(pools, name)?;
            let workers = carriers(pool, started, &mut ids, Some(&mut os_ids))?;
            activity(pool, &workers, "work_items")?;
            for worker in &workers {
                ensure!(boolean(worker, "retired")?, "unretired JVM carrier");
            }
            reconcile(
                pool,
                &workers,
                &["data_segments", "continuation_segments", "resume_segments"],
            )?;
            zero(pool, &["queued", "abandoned", "running", "faulted"])?;
            if pool.contains_key("unreported_carriers") {
                zero(pool, &["unreported_carriers"])?;
            }
            ensure!(
                count(pool, "accepted")?
                    == sum(&[count(pool, "work_items")?, count(pool, "withdrawn")?])?,
                "incomplete Java retirement"
            );
            ensure!(
                (count(pool, "io_polls")? > 0) == (name == "control"),
                "Java reactor affinity mismatch"
            );
            let data = count(pool, "data_segments")?;
            let continued = count(pool, "continuation_segments")?;
            let resumed = count(pool, "resume_segments")?;
            if name == "shared" || name == "isolated" {
                let verified = verified[usize::from(name == "isolated")];
                ensure!(
                    data == verified && resumed == twice(verified)? && continued >= resumed,
                    "missing verified Java actor or continuation work"
                );
            } else {
                ensure!(
                    data == 0 && resumed == 0 && continued == 0,
                    "unexpected actor work"
                );
            }
            Ok(())
        })();
        result.with_context(|| format!("{name} pool"))?;
    }
    validate_java_auxiliary(record(receipt, "auxiliary")?, &mut ids)
}

fn validate_java_auxiliary(aux: &Record, ids: &mut Ids) -> Result<()> {
    let monitor = positive_id(field(aux, "watchdog_thread_id")?)?;
    ensure!(ids.insert(monitor), "overlapping Java watchdog identity");
    for role in ["physical_stop_virtual", "actor_scheduler_close_virtual"] {
        let row = record(aux, role)?;
        let observed = identity_list(array(row, "observed_ids")?)?;
        let retired = identity_list(array(row, "exited_wrapper_ids")?)?;
        let total = count(row, "observed_count")?;
        let limit = count(row, "sample_limit")?;
        ensure!(
            limit > 0
                && count(row, "exited_wrapper_count")? == total
                && observed.len() as u64 == total.min(limit)
                && boolean(row, "sample_truncated")? == (total > limit)
                && observed == retired,
            "{role} missing auxiliary exit"
        );
        claim_ids(ids, &observed).with_context(|| role.to_owned())?;
    }
    let reapers = record(aux, "native_reaper_callback")?;
    let observed = identity_list(array(reapers, "observed_ids")?)?;
    let exited = identity_list(array(reapers, "verified_os_exit_ids")?)?;
    let pairs = rows(reapers, "observations")?;
    ensure!(
        array(reapers, "unproved_ids")?.is_empty()
            && observed == exited
            && observed == row_identities(&pairs, "id")?,
        "unverified native carrier reaper exit"
    );
    for pair in pairs {
        positive_id(field(pair, "os_thread_id")?)?;
    }
    claim_ids(ids, &observed).context("native reaper overlaps another Java carrier")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CAPS: [u64; 3] = [2, 3, 4];
    const FIXTURES: [(&str, &str); 4] = [
        ("java", include_str!("../../pool-receipts/java.json")),
        ("net", include_str!("../../pool-receipts/net.json")),
        ("llvm", include_str!("../../pool-receipts/llvm.json")),
        (
            "cranelift",
            include_str!("../../pool-receipts/cranelift.json"),
        ),
    ];

    fn sample(raw: &str) -> (Value, [u64; 2]) {
        let sample: Value = serde_json::from_str(raw).unwrap();
        let verified = [
            sample["counts"]["shared"].as_u64().unwrap(),
            sample["counts"]["isolated"].as_u64().unwrap(),
        ];
        (sample["receipt"].clone(), verified)
    }

    fn rejected(backend: &str, receipt: &Value, verified: [u64; 2], fault: &str) {
        assert!(
            validate(backend, CAPS, verified, receipt).is_err(),
            "{backend} accepted corrupted {fault}"
        );
    }

    #[test]
    fn real_receipts_and_unordered_identities() {
        for (backend, raw) in FIXTURES {
            let (mut receipt, verified) = sample(raw);
            validate(backend, CAPS, verified, &receipt).unwrap();
            for pool in receipt["pools"].as_object_mut().unwrap().values_mut() {
                pool["carrier_ids"].as_array_mut().unwrap().reverse();
                let workers = pool["carriers"].as_array_mut().unwrap();
                if workers.len() > 1 {
                    workers.rotate_left(1);
                }
            }
            if backend == "java" {
                receipt["auxiliary"]["native_reaper_callback"]["observations"]
                    .as_array_mut()
                    .unwrap()
                    .reverse();
            }
            validate(backend, CAPS, verified, &receipt).unwrap();
        }
    }

    #[test]
    fn corrupt_common_receipts() {
        for (backend, raw) in FIXTURES {
            let (original, verified) = sample(raw);
            let mut receipt = original.clone();
            let control_id = receipt["pools"]["control"]["carriers"][0]["id"].clone();
            receipt["pools"]["shared"]["carrier_ids"][0] = control_id.clone();
            receipt["pools"]["shared"]["carriers"][0]["id"] = control_id;
            rejected(backend, &receipt, verified, "overlapping carrier");

            for (path, corruption) in [
                (["configured", "shared"], json!(4)),
                (["started", "shared"], json!(2)),
            ] {
                let mut receipt = original.clone();
                receipt[path[0]][path[1]] = corruption;
                rejected(backend, &receipt, verified, "pool count");
            }
            for corruption in [json!(false), json!(1), Value::Null] {
                let mut receipt = original.clone();
                receipt["drained"] = corruption;
                rejected(backend, &receipt, verified, "drain");
            }
            let mut receipt = original.clone();
            receipt["pools"].as_object_mut().unwrap().remove("isolated");
            rejected(backend, &receipt, verified, "missing pool");

            for corruption in [json!(1), json!(true), json!(-1), json!(0.0)] {
                let mut receipt = original.clone();
                receipt["pools"]["control"]["rejected"] = corruption;
                rejected(backend, &receipt, verified, "rejection");
            }
            let mut receipt = original.clone();
            let key = if backend == "java" || backend == "net" {
                "work_items"
            } else {
                "turns"
            };
            receipt["pools"]["shared"]["carriers"][0][key] = json!(u64::MAX);
            rejected(backend, &receipt, verified, "counter overflow");

            if backend != "net" {
                let mut receipt = original.clone();
                let id = receipt["pools"]["control"]["carriers"][0]["os_thread_id"].clone();
                receipt["pools"]["shared"]["carriers"][0]["os_thread_id"] = id;
                rejected(backend, &receipt, verified, "overlapping OS identity");
            }
            let mut receipt = original.clone();
            receipt["pools"]["shared"]["io_polls"] = json!(1);
            receipt["pools"]["shared"]["carriers"][0]["io_polls"] = json!(1);
            rejected(backend, &receipt, verified, "foreign reactor");
        }
    }

    #[test]
    fn corrupt_retirement_and_verified_work() {
        for (backend, raw) in FIXTURES {
            let (original, verified) = sample(raw);
            let mut receipt = original.clone();
            match backend {
                "java" => {
                    receipt["pools"]["shared"]["carriers"][0]["retired"] = json!(false);
                    rejected(backend, &receipt, verified, "retired carrier");
                    receipt = original.clone();
                    receipt["auxiliary"]["native_reaper_callback"]["verified_os_exit_ids"]
                        .as_array_mut()
                        .unwrap()
                        .pop();
                    rejected(backend, &receipt, verified, "native reaper");
                    receipt = original.clone();
                    receipt["auxiliary"]["actor_scheduler_close_virtual"]["sample_truncated"] =
                        json!(true);
                    rejected(backend, &receipt, verified, "virtual sample count");
                }
                "net" => {
                    receipt["reactor_disposed"] = json!(false);
                    rejected(backend, &receipt, verified, "reactor disposal");
                    receipt = original.clone();
                    receipt["pools"]["shared"]["owned_timer_reactor"] =
                        json!({"disposed": true, "pending": 1, "failure": null});
                    rejected(backend, &receipt, verified, "owned timer reactor");
                    receipt = original.clone();
                    receipt["untrusted_pool"]["host_work_items"] = json!(1);
                    rejected(backend, &receipt, verified, "untrusted scheduler work");
                }
                _ => {
                    receipt["pools"]["shared"]["pending_timers"] = json!(1);
                    rejected(backend, &receipt, verified, "pending timer");
                    receipt = original.clone();
                    receipt["pools"]["shared"]["abandoned"] = json!(1);
                    rejected(backend, &receipt, verified, "abandoned DATA");
                    receipt = original.clone();
                    receipt["pools"]["shared"]["carriers"][0]["timer_polls"] = json!(1);
                    rejected(backend, &receipt, verified, "timer activity");
                }
            }
            if backend == "java" || backend == "net" {
                receipt = original.clone();
                receipt["pending"]["actors"] = json!(1);
                rejected(backend, &receipt, verified, "pending actors");
            }
            rejected(
                backend,
                &original,
                [u64::MAX, verified[1]],
                "missing verified work",
            );
        }
    }
}
