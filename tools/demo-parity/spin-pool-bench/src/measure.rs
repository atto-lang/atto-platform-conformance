//! Observe both process CPU counters and the host CPU counters on the same
//! sampling timeline. Wall timestamps align with the benchmark's window;
//! elapsed CPU rates always use monotonic time.
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::time::{SystemTime, UNIX_EPOCH};

const NS_PER_SEC: u64 = 1_000_000_000;

#[derive(Debug, Clone, Copy)]
struct Process {
    cpu_ns: u64,
    rss_bytes: u64,
}

#[derive(Debug, Clone, Copy)]
struct Host {
    busy_ticks: u64,
    total_ticks: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct Sample {
    unix_ns: u64,
    monotonic_ns: u64,
    guest: Process,
    client: Process,
    host: Host,
}

fn wall_ns() -> Result<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)?
        .as_nanos()
        .try_into()?)
}

fn monotonic_ns() -> Result<u64> {
    let mut time: libc::timespec = unsafe { std::mem::zeroed() };
    if unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut time) } != 0 {
        return Err(std::io::Error::last_os_error()).context("clock_gettime(CLOCK_MONOTONIC)");
    }
    ensure!(
        time.tv_sec >= 0 && (0..1_000_000_000).contains(&time.tv_nsec),
        "invalid monotonic clock counter"
    );
    scale(time.tv_sec as u64, NS_PER_SEC, 1)?
        .checked_add(time.tv_nsec as u64)
        .context("monotonic clock overflow")
}

fn scale(value: u64, numerator: u64, denominator: u64) -> Result<u64> {
    ensure!(
        denominator != 0 && numerator != 0,
        "invalid counter conversion"
    );
    Ok((u128::from(value) * u128::from(numerator) / u128::from(denominator)).try_into()?)
}

fn sum(values: &[u64]) -> Result<u64> {
    values.iter().try_fold(0u64, |total, &item| {
        total.checked_add(item).context("counter sum overflow")
    })
}

#[cfg(target_os = "macos")]
#[allow(deprecated)] // Keep the observer on the existing libc dependency.
fn process(pid: u32) -> Result<Process> {
    let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
    let size = std::mem::size_of_val(&info) as libc::c_int;
    let actual = unsafe {
        libc::proc_pidinfo(
            pid.try_into()?,
            libc::PROC_PIDTASKINFO,
            0,
            (&mut info as *mut libc::proc_taskinfo).cast(),
            size,
        )
    };
    if actual <= 0 {
        return Err(std::io::Error::last_os_error())
            .with_context(|| format!("proc_pidinfo({pid})"));
    }
    ensure!(actual == size, "incomplete task information for PID {pid}");
    let mut timebase: libc::mach_timebase_info = unsafe { std::mem::zeroed() };
    let status = unsafe { libc::mach_timebase_info(&mut timebase) };
    ensure!(status == 0, "mach_timebase_info failed: {status}");
    let ticks = sum(&[info.pti_total_user, info.pti_total_system])?;
    Ok(Process {
        cpu_ns: scale(ticks, u64::from(timebase.numer), u64::from(timebase.denom))?,
        rss_bytes: info.pti_resident_size,
    })
}

#[cfg(target_os = "macos")]
#[allow(deprecated)] // Keep the observer on the existing libc dependency.
fn host() -> Result<Host> {
    // mach_host_self returns a send right. Release this sample's right even
    // when host_statistics fails.
    extern "C" {
        fn mach_port_deallocate(
            task: libc::mach_port_t,
            name: libc::mach_port_t,
        ) -> libc::kern_return_t;
    }
    let port = unsafe { libc::mach_host_self() };
    ensure!(port != 0, "mach_host_self returned a null port");
    let mut info: libc::host_cpu_load_info = unsafe { std::mem::zeroed() };
    let mut count = libc::HOST_CPU_LOAD_INFO_COUNT;
    let status = unsafe {
        libc::host_statistics(
            port,
            libc::HOST_CPU_LOAD_INFO,
            (&mut info as *mut libc::host_cpu_load_info).cast(),
            &mut count,
        )
    };
    let released = unsafe { mach_port_deallocate(libc::mach_task_self(), port) };
    ensure!(
        status == 0 && count == libc::HOST_CPU_LOAD_INFO_COUNT && released == 0,
        "host CPU statistics failed: status={status}, count={count}, deallocate={released}"
    );
    let ticks = info.cpu_ticks.map(u64::from);
    let total_ticks = sum(&ticks)?;
    Ok(Host {
        busy_ticks: total_ticks - ticks[libc::CPU_STATE_IDLE as usize],
        total_ticks,
    })
}

#[cfg(any(target_os = "linux", test))]
fn linux_process_stat(text: &str, hz: u64, page_size: u64) -> Result<Process> {
    // comm can contain spaces and parentheses. Everything after the last
    // closing parenthesis starts at the documented stat field 3.
    let (identity, fields) = text
        .rsplit_once(')')
        .context("missing process comm delimiter")?;
    ensure!(identity.contains('('), "missing process comm");
    let fields: Vec<&str> = fields.split_whitespace().collect();
    ensure!(fields.len() >= 22, "short process stat");
    let ticks = sum(&[fields[11].parse()?, fields[12].parse()?])?;
    let pages: u64 = fields[21].parse().context("invalid resident pages")?;
    Ok(Process {
        cpu_ns: scale(ticks, NS_PER_SEC, hz)?,
        rss_bytes: pages
            .checked_mul(page_size)
            .context("resident bytes overflow")?,
    })
}

#[cfg(target_os = "linux")]
fn process(pid: u32) -> Result<Process> {
    let hz = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };
    let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    ensure!(hz > 0 && page > 0, "invalid process counter units");
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat"))?;
    linux_process_stat(&stat, hz.try_into()?, page.try_into()?)
}

#[cfg(any(target_os = "linux", test))]
fn linux_host_stat(text: &str) -> Result<Host> {
    let mut fields = text
        .lines()
        .next()
        .context("missing host CPU row")?
        .split_whitespace();
    ensure!(fields.next() == Some("cpu"), "missing aggregate CPU row");
    // guest and guest_nice are already included in user and nice.
    let ticks = fields
        .take(8)
        .map(str::parse::<u64>)
        .collect::<std::result::Result<Vec<_>, _>>()?;
    ensure!(ticks.len() == 8, "short aggregate CPU row");
    let total_ticks = sum(&ticks)?;
    let idle = sum(&[ticks[3], ticks[4]])?;
    Ok(Host {
        busy_ticks: total_ticks - idle,
        total_ticks,
    })
}

#[cfg(target_os = "linux")]
fn host() -> Result<Host> {
    linux_host_stat(&std::fs::read_to_string("/proc/stat")?)
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
compile_error!("spin-pool-bench CPU observation requires Linux or macOS");

/// The OS can remove the load client's process statistics before waitpid
/// reports the exit. The controller must still collect and check that status.
#[derive(Debug)]
pub struct ClientGone;
impl std::fmt::Display for ClientGone {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("load client no longer observable")
    }
}
impl std::error::Error for ClientGone {}

pub fn sample(guest: u32, client: u32) -> Result<Sample> {
    ensure!(
        guest != 0 && client != 0 && guest != client,
        "invalid observed PIDs"
    );
    let begin_wall = wall_ns()?;
    let begin_mono = monotonic_ns()?;
    let guest = process(guest).context("guest process observation")?;
    let client = process(client).map_err(|err| {
        let os = err
            .downcast_ref::<std::io::Error>()
            .and_then(std::io::Error::raw_os_error);
        if matches!(os, Some(libc::ESRCH | libc::ENOENT)) {
            err.context(ClientGone)
        } else {
            err.context("load client process observation")
        }
    })?;
    let host = host().context("host CPU observation")?;
    let end_mono = monotonic_ns()?;
    let end_wall = wall_ns()?;
    ensure!(
        end_wall >= begin_wall && end_mono >= begin_mono,
        "sample clock regressed"
    );
    Ok(Sample {
        unix_ns: begin_wall + (end_wall - begin_wall) / 2,
        monotonic_ns: begin_mono + (end_mono - begin_mono) / 2,
        guest,
        client,
        host,
    })
}

fn difference(new: u64, old: u64, name: &str) -> Result<u64> {
    new.checked_sub(old)
        .with_context(|| format!("{name} counter regressed"))
}

fn ratio(numerator: u64, denominator: u64) -> Option<f64> {
    (denominator != 0).then(|| numerator as f64 / denominator as f64)
}

/// Recompute resource measurements from the original integer counters.
pub fn replay(record: &Value, start: u64, ms: u64) -> Result<()> {
    let samples = record["samples"]
        .as_array()
        .context("missing CPU observations")?
        .iter()
        .map(|r| {
            let n = |k: &str| r[k].as_u64().with_context(|| format!("missing {k}"));
            Ok(Sample {
                unix_ns: n("unix_ns")?,
                monotonic_ns: n("monotonic_ns")?,
                guest: Process {
                    cpu_ns: n("guest_cpu_ns")?,
                    rss_bytes: n("guest_rss_bytes")?,
                },
                client: Process {
                    cpu_ns: n("client_cpu_ns")?,
                    rss_bytes: n("client_rss_bytes")?,
                },
                host: Host {
                    busy_ticks: n("host_busy_ticks")?,
                    total_ticks: n("host_total_ticks")?,
                },
            })
        })
        .collect::<Result<Vec<_>>>()?;
    ensure!(
        summary(&samples, start, ms)? == *record,
        "resource measurements differ from samples"
    );
    Ok(())
}

pub fn summary(samples: &[Sample], start: u64, ms: u64) -> Result<Value> {
    let end = start
        .checked_add(
            ms.checked_mul(1_000_000)
                .context("measurement duration overflow")?,
        )
        .context("measurement end overflow")?;
    let inside = |sample: &Sample| sample.unix_ns >= start && sample.unix_ns <= end;
    let mut peak = None;
    let mut raw = Vec::with_capacity(samples.len());
    for sample in samples {
        ensure!(
            sample.host.busy_ticks <= sample.host.total_ticks,
            "host busy counter exceeds total"
        );
        if inside(sample) {
            peak = Some(peak.map_or(sample.guest.rss_bytes, |old: u64| {
                old.max(sample.guest.rss_bytes)
            }));
        }
        raw.push(json!({
            "unix_ns": sample.unix_ns, "monotonic_ns": sample.monotonic_ns,
            "guest_cpu_ns": sample.guest.cpu_ns, "guest_rss_bytes": sample.guest.rss_bytes,
            "client_cpu_ns": sample.client.cpu_ns, "client_rss_bytes": sample.client.rss_bytes,
            "host_busy_ticks": sample.host.busy_ticks, "host_total_ticks": sample.host.total_ticks
        }));
    }
    let mut intervals = Vec::with_capacity(samples.len().saturating_sub(1));
    let mut totals = [0u64; 5]; // elapsed, guest CPU, client CPU, host busy, host total
    for pair in samples.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        ensure!(
            b.unix_ns > a.unix_ns && b.monotonic_ns > a.monotonic_ns,
            "sample time did not advance"
        );
        let elapsed = b.monotonic_ns - a.monotonic_ns;
        let guest = difference(b.guest.cpu_ns, a.guest.cpu_ns, "guest CPU")?;
        let client = difference(b.client.cpu_ns, a.client.cpu_ns, "client CPU")?;
        let busy = difference(b.host.busy_ticks, a.host.busy_ticks, "host busy")?;
        let total = difference(b.host.total_ticks, a.host.total_ticks, "host total")?;
        ensure!(busy <= total, "host busy delta exceeds total delta");
        ensure!(
            (b.unix_ns - a.unix_ns).abs_diff(elapsed) < 50_000_000,
            "wall clock changed during sampling"
        );
        let measured = inside(a) && inside(b);
        intervals.push(json!({
            "start_unix_ns": a.unix_ns, "end_unix_ns": b.unix_ns, "measured": measured,
            "seconds": elapsed as f64 / NS_PER_SEC as f64,
            "guest_cores": ratio(guest, elapsed), "client_cores": ratio(client, elapsed),
            "host_busy": ratio(busy, total),
        }));
        // Only whole measured intervals contribute; do not infer a CPU rate
        // within the overlap of a warmup or post-measurement interval.
        if measured {
            for (accumulator, delta) in totals.iter_mut().zip([elapsed, guest, client, busy, total])
            {
                *accumulator = accumulator
                    .checked_add(delta)
                    .context("measurement sum overflow")?;
            }
        }
    }
    let observed = if totals[0] == 0 {
        Value::Null
    } else {
        json!({
            "guest_cores": ratio(totals[1], totals[0]),
            "client_cores": ratio(totals[2], totals[0]),
            "host_busy": ratio(totals[3], totals[4]),
            "seconds": totals[0] as f64 / NS_PER_SEC as f64,
        })
    };
    Ok(
        json!({"observed": observed, "peak_rss_bytes_sampled": peak, "samples": raw, "intervals": intervals}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn point(wall_ms: u64, mono_ms: u64, cpu_ms: u64, busy: u64, total: u64) -> Sample {
        Sample {
            unix_ns: wall_ms * 1_000_000,
            monotonic_ns: mono_ms * 1_000_000,
            guest: Process {
                cpu_ns: cpu_ms * 1_000_000,
                rss_bytes: wall_ms,
            },
            client: Process {
                cpu_ns: cpu_ms * 500_000,
                rss_bytes: 1,
            },
            host: Host {
                busy_ticks: busy,
                total_ticks: total,
            },
        }
    }

    #[test]
    fn window_and_monotonic_weighting() {
        let values = [
            point(900, 0, 0, 0, 0),
            point(1000, 100, 200, 10, 20),
            point(1110, 200, 400, 15, 40),
            point(1310, 400, 500, 45, 80),
            point(1510, 600, 1000, 60, 100),
        ];
        let report = summary(&values, 1_000_000_000, 400).unwrap();
        assert_eq!(report["observed"]["guest_cores"], 1.0);
        assert_eq!(report["observed"]["client_cores"], 0.5);
        assert_eq!(report["observed"]["seconds"], 0.3);
        assert_eq!(report["observed"]["host_busy"], 35.0 / 60.0);
        assert_eq!(report["peak_rss_bytes_sampled"], 1310);
        replay(&report, 1_000_000_000, 400).unwrap();
        let mut corrupted = report.clone();
        corrupted["observed"]["guest_cores"] = json!(16.0);
        assert!(replay(&corrupted, 1_000_000_000, 400).is_err());
        assert!(replay(&report, 1_100_000_000, 200).is_err());
        assert_eq!(report["intervals"][0]["measured"], false);
        assert_eq!(report["intervals"][1]["measured"], true);
        assert_eq!(report["intervals"][3]["measured"], false);
        assert!(summary(&values, 1_100_000_000, 200).unwrap()["observed"].is_null());
        assert!(summary(&[], 0, 1000).unwrap()["observed"].is_null());
    }

    #[test]
    fn reject_counter_regression_and_invalid_host_delta() {
        assert!(summary(&[point(100, 1, 0, 1, 2), point(300, 101, 2, 4, 6)], 0, 400).is_err());
        let a = point(1, 1, 2, 5, 10);
        assert!(summary(&[a, point(2, 2, 1, 6, 12)], 0, 100).is_err());
        assert!(summary(&[a, point(2, 2, 3, 7, 11)], 0, 100).is_err());
        assert!(summary(&[a, point(2, 1, 3, 6, 12)], 0, 100).is_err());
        assert!(summary(&[], u64::MAX, 1).is_err());
    }

    #[test]
    fn live_counters() {
        let mut peer = std::process::Command::new("sleep")
            .arg("2")
            .spawn()
            .unwrap();
        // /proc may briefly report zero RSS while the loader starts.
        let mut result = sample(peer.id(), std::process::id());
        for _ in 0..20 {
            if result.as_ref().is_ok_and(|s| s.guest.rss_bytes > 0) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
            result = sample(peer.id(), std::process::id());
        }
        peer.kill().unwrap();
        peer.wait().unwrap();
        let observed = result.unwrap();
        assert!(observed.guest.rss_bytes > 0);
        assert!(observed.client.rss_bytes > 0);
        assert!(observed.host.total_ticks > 0);
        assert!(observed.host.busy_ticks <= observed.host.total_ticks);
    }

    #[test]
    fn linux_parsing_and_darwin_timebase() {
        let proc_stat = "42 (name with ) bracket) S 0 0 0 0 0 0 0 0 0 0 25 75 0 0 0 0 0 0 0 0 20";
        let process = linux_process_stat(proc_stat, 100, 4096).unwrap();
        assert_eq!(process.cpu_ns, NS_PER_SEC);
        assert_eq!(process.rss_bytes, 81920);
        assert!(linux_process_stat("42 (broken) S", 100, 4096).is_err());
        let host = linux_host_stat("cpu  1 2 3 4 5 6 7 8 1000 1000\ncpu0 1 2").unwrap();
        assert_eq!(host.total_ticks, 36);
        assert_eq!(host.busy_ticks, 27);
        assert!(linux_host_stat("cpu 1 2 broken").is_err());
        assert_eq!(scale(24_000_000, 125, 3).unwrap(), NS_PER_SEC);
        assert!(scale(1, 125, 0).is_err());
    }
}
