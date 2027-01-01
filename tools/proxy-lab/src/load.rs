//! Closed-loop load. Every body is checked byte for byte; any mismatch is a failure.
use crate::http::*;
use crate::origin::pattern;
use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::{Arc, Barrier};
use std::time::{Duration, Instant};

pub struct Job { pub addr: SocketAddr, pub target: String, pub host: String, pub size: usize, pub clients: usize, pub secs: f64, pub warm: f64, pub fresh: bool, pub tunnel: Option<String>, pub halfway: Option<String>, pub pid: Option<u32> }
#[derive(Default)]
struct Part { lat: Vec<u32>, errors: u64, first_error: Option<String>, versions: BTreeMap<String, u64>, reconnects: u64 }

fn connect(j: &Job) -> std::io::Result<Conn> {
    let mut c = Conn::open(j.addr)?;
    if let Some(t) = &j.tunnel {
        c.send(format!("CONNECT {t} HTTP/1.1\r\nHost: {t}\r\n\r\n").as_bytes())?;
        let h = c.head()?.ok_or_else(|| std::io::Error::other("closed on CONNECT"))?;
        if h.status() != 200 { return Err(std::io::Error::other(h.line)); }
    }
    Ok(c)
}
pub fn run(j: Job) -> bool {
    let want = Arc::new(pattern(j.size));
    let j = Arc::new(j);
    let gate = Arc::new(Barrier::new(j.clients + 1));
    let hs: Vec<_> = (0..j.clients).map(|_| {
        let (j, gate, want) = (j.clone(), gate.clone(), want.clone());
        std::thread::spawn(move || {
            let req = format!("GET {} HTTP/1.1\r\nHost: {}\r\n{}\r\n", j.target, j.host, if j.fresh { "Connection: close\r\n" } else { "" });
            let (mut p, mut c) = (Part::default(), None);
            let one = |c: &mut Option<Conn>, p: &mut Part| -> std::io::Result<()> {
                if c.is_none() { *c = Some(connect(&j)?); p.reconnects += 1; }
                let k = c.as_mut().unwrap();
                k.send(req.as_bytes())?;
                let h = k.head()?.ok_or_else(|| std::io::Error::other("closed before response"))?;
                let (mut at, mut same) = (0usize, true);
                k.body(&h, false, &mut |b| { same &= want.get(at..at + b.len()) == Some(b); at += b.len(); })?;
                if h.status() != 200 || !same || at != want.len() { return Err(std::io::Error::other(format!("{} body={at} same={same}", h.line))); }
                if let Some(v) = h.get("x-proxy-version") {
                    match p.versions.get_mut(v) { Some(n) => *n += 1, None => { p.versions.insert(v.into(), 1); } }
                }
                if j.fresh || h.close() { *c = None; }
                Ok(())
            };
            let warm = Instant::now();
            while warm.elapsed().as_secs_f64() < j.warm { if one(&mut c, &mut p).is_err() { c = None; std::thread::sleep(Duration::from_millis(5)); } }
            p = Part::default();
            gate.wait();
            let t0 = Instant::now();
            while t0.elapsed().as_secs_f64() < j.secs {
                let t = Instant::now();
                match one(&mut c, &mut p) {
                    Ok(()) => p.lat.push(t.elapsed().as_micros().min(u32::MAX as u128) as u32),
                    Err(e) => { p.errors += 1; p.first_error.get_or_insert(e.to_string()); c = None; std::thread::sleep(Duration::from_millis(1)); }
                }
            }
            p
        })
    }).collect();
    gate.wait();
    let t0 = Instant::now();
    let cpu0 = j.pid.and_then(crate::cpu::micros);
    let swap = j.halfway.clone().map(|cmd| {
        std::thread::sleep(Duration::from_secs_f64(j.secs / 2.0));
        let t = Instant::now();
        let ok = std::process::Command::new("sh").args(["-c", &cmd]).status().is_ok_and(|s| s.success());
        eprintln!("halfway command: {} after {} ms", if ok { "ok" } else { "FAILED" }, t.elapsed().as_millis());
        ok
    });
    let parts: Vec<Part> = hs.into_iter().map(|h| h.join().unwrap()).collect();
    let el = t0.elapsed().as_secs_f64();
    let cpu = cpu0.and_then(|a| Some(crate::cpu::micros(j.pid?)?.saturating_sub(a)));
    let mut lat: Vec<u32> = parts.iter().flat_map(|p| p.lat.iter().copied()).collect();
    lat.sort_unstable();
    let q = |f: f64| lat.get(((lat.len() as f64 * f) as usize).min(lat.len().saturating_sub(1))).copied().unwrap_or(0) as f64 / 1000.0;
    let errors: u64 = parts.iter().map(|p| p.errors).sum();
    let mut versions = BTreeMap::new();
    for p in &parts { for (k, n) in &p.versions { *versions.entry(k.clone()).or_insert(0) += n; } }
    // The slowest and the fastest client. Far apart, they show that the proxy serves its connections unevenly.
    let each = || parts.iter().map(|p| p.lat.len());
    println!("{{\"requests\":{},\"rps\":{:.0},\"mib_s\":{:.1},\"p50_ms\":{:.3},\"p90_ms\":{:.3},\"p99_ms\":{:.3},\"p999_ms\":{:.3},\"cpu_us_per_request\":{},\"client_requests\":[{},{}],\"errors\":{errors},\"reconnects\":{},\"versions\":{versions:?},\"first_error\":{:?}}}",
        lat.len(), lat.len() as f64 / el, (lat.len() * j.size) as f64 / el / 1048576.0, q(0.5), q(0.9), q(0.99), q(0.999),
        cpu.map_or("null".into(), |c| format!("{:.1}", c as f64 / lat.len().max(1) as f64)),
        each().min().unwrap_or(0), each().max().unwrap_or(0),
        parts.iter().map(|p| p.reconnects).sum::<u64>(), parts.iter().find_map(|p| p.first_error.clone()).unwrap_or_default());
    if let Some(ok) = swap {
        if !ok || versions.len() != 2 { eprintln!("FAIL upgrade: expected two versions, saw {versions:?}"); return false; }
    }
    errors == 0 && !lat.is_empty()
}
