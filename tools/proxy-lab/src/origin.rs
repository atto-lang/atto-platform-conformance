//! Keep-alive origin. One thread per connection; the proxy bounds how many exist.
use crate::http::*;
use std::net::{Shutdown, SocketAddr, TcpListener};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Arc;
use std::time::Duration;

#[derive(Default)]
pub struct Stats {
    pub connections: AtomicU64,
    pub requests: AtomicU64,
    pub open: AtomicU64,
}
pub fn pattern(n: usize) -> Vec<u8> {
    (0..n).map(|i| (i * 31 + (i >> 8)) as u8).collect()
}
fn reply(status: &str, name: &str, extra: &str, body: &[u8]) -> Vec<u8> {
    let mut v = format!("HTTP/1.1 {status}\r\nContent-Type: application/octet-stream\r\nX-Origin: {name}\r\n{extra}Content-Length: {}\r\n\r\n", body.len()).into_bytes();
    v.extend_from_slice(body);
    v
}
fn serve(mut c: Conn, name: &str, st: &Stats) -> std::io::Result<()> {
    let (mut last, mut cached) = (usize::MAX, vec![]);
    while let Some(h) = c.head()? {
        st.requests.fetch_add(1, Relaxed);
        let mut p = h.line.split(' ');
        let (method, target) = (p.next().unwrap_or("").to_string(), p.next().unwrap_or("").to_string());
        let mut body = vec![];
        c.body(&h, false, &mut |b| body.extend_from_slice(b))?;
        let path = target.split('?').next().unwrap_or("");
        let n = path.rsplit('/').next().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0).min(64 << 20);
        if path.contains("/bytes/") {
            if last != n {
                cached = reply("200 OK", name, "", &pattern(n));
                last = n;
            }
            let end = if method == "HEAD" { cached.len() - n } else { cached.len() };
            c.send(&cached[..end])?;
        } else if path.contains("/chunked/") {
            c.send(format!("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nX-Origin: {name}\r\nTransfer-Encoding: chunked\r\n\r\n").as_bytes())?;
            for part in pattern(n).chunks(10_007) {
                let mut f = format!("{:x}\r\n", part.len()).into_bytes();
                f.extend_from_slice(part);
                f.extend_from_slice(b"\r\n");
                c.send(&f)?;
            }
            c.send(b"0\r\n\r\n")?;
        } else if path.ends_with("/truncated") {
            c.send(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 50000\r\n\r\nonly this")?;
            std::thread::sleep(Duration::from_millis(30));
            return c.s.shutdown(Shutdown::Both);
        } else if path.ends_with("/dead") {
            return c.s.shutdown(Shutdown::Both);
        } else if path.ends_with("/slow") {
            std::thread::sleep(Duration::from_millis(400));
            c.send(&reply("200 OK", name, "", b"slow"))?;
        } else if path.ends_with("/echo") {
            c.send(&reply("200 OK", name, &format!("X-Method: {method}\r\n"), &body))?;
        } else if path.ends_with("/headers") {
            let t: String = h.headers.iter().map(|(k, v)| format!("{}: {v}\n", k.to_lowercase())).collect();
            c.send(&reply("200 OK", name, "Connection: keep-alive, X-Secret-Hop\r\nX-Secret-Hop: 1\r\nSet-Cookie: one=1\r\nSet-Cookie: two=2\r\nX-Custom: kept\r\nETag: \"v1\"\r\n", t.as_bytes()))?;
        } else if path.ends_with("/empty") {
            c.send(format!("HTTP/1.1 204 No Content\r\nX-Origin: {name}\r\n\r\n").as_bytes())?;
        } else {
            c.send(&reply("404 Not Found", name, "", b"origin: no such path"))?;
        }
        if h.close() {
            return Ok(());
        }
    }
    Ok(())
}
pub fn start(a: SocketAddr, name: &'static str) -> std::io::Result<Arc<Stats>> {
    let l = TcpListener::bind(a)?;
    let st = Arc::new(Stats::default());
    let out = st.clone();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let st = st.clone();
            st.connections.fetch_add(1, Relaxed);
            st.open.fetch_add(1, Relaxed);
            std::thread::spawn(move || {
                if let Ok(c) = Conn::new(s) {
                    let _ = c.s.set_read_timeout(None);
                    let _ = serve(c, name, &st);
                }
                st.open.fetch_sub(1, Relaxed);
            });
        }
    });
    Ok(out)
}
/// Raw echo that answers only after the client half-closes: proves half-close works.
pub fn start_raw(a: SocketAddr) -> std::io::Result<()> {
    let l = TcpListener::bind(a)?;
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            std::thread::spawn(move || {
                use std::io::{Read, Write};
                let (mut s, mut all, mut b) = (s, vec![], [0u8; 65536]);
                while let Ok(n) = s.read(&mut b) {
                    if n == 0 { break; }
                    all.extend_from_slice(&b[..n]);
                    if b[..n].ends_with(b"PING\n") { let _ = s.write_all(b"PONG\n"); }
                }
                let _ = s.write_all(format!("total={}\n", all.len()).as_bytes());
            });
        }
    });
    Ok(())
}
