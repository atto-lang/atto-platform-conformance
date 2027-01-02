// Real persistent HTTP/1.1 load for the simultaneous shared/isolated Spin pool routes.
// Build: rustc --edition=2021 -O spin-pool-load.rs -o spin-pool-load
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{Barrier, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const ROUTES: [&str; 2] = ["shared", "isolated"];

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn verify_response(stream: &mut BufReader<TcpStream>, request: &[u8], mode: &str) -> io::Result<()> {
    stream.get_mut().write_all(request)?;
    let mut line = String::new();
    if stream.read_line(&mut line)? == 0 || !line.starts_with("HTTP/1.1 200 ") {
        return Err(invalid(&format!("expected HTTP/1.1 200, status line {line:?} (empty means EOF)")));
    }
    let mut length = false;
    let mut actor_mode = false;
    let mut work_verified = false;
    let mut header_bytes = line.len();
    loop {
        line.clear();
        if stream.read_line(&mut line)? == 0 {
            return Err(invalid("response ended before complete headers"));
        }
        header_bytes += line.len();
        if header_bytes > 16 * 1024 {
            return Err(invalid("response header budget exceeded"));
        }
        if line == "\r\n" {
            break;
        }
        let (name, value) = line
            .strip_suffix("\r\n")
            .and_then(|line| line.split_once(':'))
            .ok_or_else(|| invalid("malformed response header"))?;
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            if length || value != "3" {
                return Err(invalid("invalid or duplicate content length"));
            }
            length = true;
        } else if name.eq_ignore_ascii_case("x-actor-mode") {
            if actor_mode || value != mode {
                return Err(invalid("incorrect or duplicate actor mode"));
            }
            actor_mode = true;
        } else if name.eq_ignore_ascii_case("x-work-verified") {
            if work_verified || value != "1" {
                return Err(invalid("cooperative actor checkpoint not verified"));
            }
            work_verified = true;
        } else if name.eq_ignore_ascii_case("transfer-encoding") {
            return Err(invalid("unexpected transfer encoding"));
        } else if name.eq_ignore_ascii_case("connection") && value.eq_ignore_ascii_case("close") {
            return Err(invalid("persistent connection closed by server"));
        }
    }
    if !(length && actor_mode && work_verified) {
        return Err(invalid("missing required response framing or actor proof"));
    }
    let mut body = [0; 3];
    stream.read_exact(&mut body)?;
    if body != *b"ok\n" {
        return Err(invalid("incorrect response bytes"));
    }
    Ok(())
}

#[derive(Default)]
struct ResultRow {
    warmup: u64,
    completed: u64,
    drained: u64,
    latencies_ns: Vec<u64>,
    completed_by_second: Vec<u64>,
}

impl ResultRow {
    // Score the same completion timestamp for the deadline, latency and timeline.
    fn record(&mut self, before: Instant, after: Instant, start: Instant, deadline: Instant) {
        if before < start {
            self.warmup += 1;
            return;
        }
        self.latencies_ns.push((after - before).as_nanos() as u64);
        if after > deadline {
            self.drained += 1;
            return;
        }
        // Bins are [n, n+1), with an inclusive deadline on the last bin.
        let offset = after - start;
        let bin = if after == deadline {
            (offset - Duration::from_nanos(1)).as_secs()
        } else {
            offset.as_secs()
        } as usize;
        if bin >= self.completed_by_second.len() {
            self.completed_by_second.resize(bin + 1, 0);
        }
        self.completed_by_second[bin] += 1;
        self.completed += 1;
    }
}

fn client(
    address: SocketAddr,
    mode: &str,
    connected: &Barrier,
    start: &Barrier,
    epoch: &OnceLock<Instant>,
    warmup: Duration,
    measurement: Duration,
) -> io::Result<ResultRow> {
    let connection = TcpStream::connect_timeout(&address, Duration::from_secs(10));
    connected.wait();
    start.wait();
    let connection = connection?;
    connection.set_nodelay(true)?;
    connection.set_read_timeout(Some(Duration::from_secs(10)))?;
    connection.set_write_timeout(Some(Duration::from_secs(10)))?;
    let mut stream = BufReader::new(connection);
    let request = format!("GET /pooled/{mode} HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n");
    let measured_start = *epoch.get().expect("synchronized epoch") + warmup;
    let deadline = measured_start + measurement;
    let mut result = ResultRow::default();
    loop {
        let before = Instant::now();
        if before >= deadline {
            break;
        }
        verify_response(&mut stream, request.as_bytes(), mode).map_err(|e|
            invalid(&format!("route={mode} ordinal={} elapsed={:?} {e}",
                result.warmup + result.completed + result.drained + 1, epoch.get().unwrap().elapsed())))?;
        result.record(before, Instant::now(), measured_start, deadline);
    }
    Ok(result)
}

fn percentile_ms(sorted: &[u64], numerator: usize, denominator: usize) -> f64 {
    let rank = (sorted.len() * numerator).div_ceil(denominator);
    sorted[rank - 1] as f64 / 1_000_000.0
}

fn summarize(results: Vec<ResultRow>, measured_ms: u64) -> io::Result<String> {
    let warmup: u64 = results.iter().map(|r| r.warmup).sum();
    let completed: u64 = results.iter().map(|r| r.completed).sum();
    let drained: u64 = results.iter().map(|r| r.drained).sum();
    let mut bins = vec![0u64; measured_ms.div_ceil(1000) as usize];
    for row in &results {
        if row.completed_by_second.len() > bins.len()
            || row.completed_by_second.iter().sum::<u64>() != row.completed
        {
            return Err(invalid("inconsistent completion timeline"));
        }
        for (sum, count) in bins.iter_mut().zip(&row.completed_by_second) {
            *sum += count;
        }
    }
    let mut latency: Vec<_> = results.into_iter().flat_map(|r| r.latencies_ns).collect();
    if completed == 0 || latency.len() as u64 != completed + drained {
        return Err(invalid("missing measured responses or inconsistent counts"));
    }
    latency.sort_unstable();
    Ok(format!(
        "{{\"warmup_requests\":{warmup},\"measured_completed\":{completed},\"drained_after_deadline\":{drained},\"verified_total\":{},\"latency_samples\":{},\"requests_per_second\":{:.3},\"p50_ms\":{:.6},\"p95_ms\":{:.6},\"p99_ms\":{:.6},\"p999_ms\":{:.6},\"completed_by_second\":{bins:?}}}",
        warmup + completed + drained, latency.len(), completed as f64 * 1000.0 / measured_ms as f64,
        percentile_ms(&latency, 50, 100), percentile_ms(&latency, 95, 100),
        percentile_ms(&latency, 99, 100), percentile_ms(&latency, 999, 1000)
    ))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 5 {
        return Err("usage: spin-pool-load PORT CLIENTS_PER_ROUTE WARMUP_MS MEASURED_MS".into());
    }
    let port: u16 = args[1].parse()?;
    let per_route: usize = args[2].parse()?;
    let warmup_ms: u64 = args[3].parse()?;
    let measured_ms: u64 = args[4].parse()?;
    if port == 0 || !(1..=256).contains(&per_route) || measured_ms == 0 {
        return Err("invalid benchmark limits".into());
    }
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let warmup = Duration::from_millis(warmup_ms);
    let measurement = Duration::from_millis(measured_ms);
    let total = per_route * ROUTES.len();
    let connected = Barrier::new(total + 1);
    let start = Barrier::new(total + 1);
    let epoch = OnceLock::new();
    let (results, anchor) = thread::scope(|scope| {
        let mut workers = Vec::with_capacity(total);
        for mode in ROUTES {
            for _ in 0..per_route {
                workers.push(scope.spawn(|| client(address, mode, &connected, &start, &epoch, warmup, measurement)));
            }
        }
        connected.wait();
        // Wall time only aligns process samples. All scoring uses monotonic time.
        let anchor = SystemTime::now();
        epoch.set(Instant::now()).expect("initialize epoch");
        start.wait();
        (workers.into_iter().map(|w| w.join().expect("worker panicked"))
            .collect::<io::Result<Vec<_>>>(), anchor)
    });
    let measurement_start_unix_ns = (anchor.duration_since(UNIX_EPOCH)? + warmup).as_nanos();
    let mut results = results?;
    let isolated = results.split_off(per_route);
    println!("{{\"clients_per_route\":{per_route},\"warmup_ms\":{warmup_ms},\"measurement_ms\":{measured_ms},\"measurement_start_unix_ns\":{measurement_start_unix_ns},\"shared\":{},\"isolated\":{},\"failures\":0,\"retries\":0}}",
        summarize(results, measured_ms)?, summarize(isolated, measured_ms)?);
    Ok(())
}
