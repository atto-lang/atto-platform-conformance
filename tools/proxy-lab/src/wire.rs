//! Behaviour checks against a running proxy. Each check uses its own sockets.
use crate::http::*;
use crate::origin::{pattern, Stats};
use std::net::{Shutdown, SocketAddr};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::Arc;
use std::time::{Duration, Instant};

type R = Result<(), String>;
pub struct Ctx { pub proxy: SocketAddr, pub a: SocketAddr, pub raw: SocketAddr, pub denied: SocketAddr, pub sa: Arc<Stats>, pub sb: Arc<Stats> }
pub struct Reply { pub h: Head, pub body: Vec<u8> }

fn e(x: impl ToString) -> String { x.to_string() }
fn on(c: &mut Conn, method: &str, target: &str, extra: &str, body: &[u8]) -> Result<Reply, String> {
    let mut m = format!("{method} {target} HTTP/1.1\r\nHost: proxy.test\r\n{extra}\r\n").into_bytes();
    m.extend_from_slice(body);
    c.send(&m).map_err(e)?;
    let h = c.head().map_err(e)?.ok_or("closed without a response")?;
    let mut b = vec![];
    let none = method == "HEAD" || matches!(h.status(), 204 | 304);
    c.body(&h, none, &mut |x| b.extend_from_slice(x)).map_err(e)?;
    Ok(Reply { h, body: b })
}
fn ask(x: &Ctx, method: &str, target: &str, extra: &str, body: &[u8]) -> Result<Reply, String> {
    on(&mut Conn::open(x.proxy).map_err(e)?, method, target, extra, body)
}
fn want(r: &Reply, status: u16, body: Option<&[u8]>) -> R {
    if r.h.status() != status { return Err(format!("expected {status}, got {} {:?}", r.h.line, String::from_utf8_lossy(&r.body[..r.body.len().min(120)]))); }
    if let Some(b) = body { if r.body != b { return Err(format!("body differs: {} bytes, expected {}", r.body.len(), b.len())); } }
    Ok(())
}
fn eventually(what: &str, f: impl Fn() -> bool) -> R {
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(5) { if f() { return Ok(()); } std::thread::sleep(Duration::from_millis(20)); }
    Err(format!("never happened: {what}"))
}

/// Checks shared by every proxy. `u` turns an origin path into the target this proxy expects.
fn common(x: &Ctx, u: &dyn Fn(&str) -> String, out: &mut Vec<(String, R)>) {
    let mut t = |n: &str, f: &dyn Fn() -> R| out.push((n.into(), f()));
    t("exact bodies 0, 1, 8192, 65536, 1 MiB", &|| {
        for n in [0usize, 1, 8192, 65536, 1 << 20] { want(&ask(x, "GET", &u(&format!("/bytes/{n}")), "", b"")?, 200, Some(&pattern(n))).map_err(|m| format!("{n}: {m}"))?; }
        Ok(())
    });
    t("chunked origin body is exact", &|| want(&ask(x, "GET", &u("/chunked/300000"), "", b"")?, 200, Some(&pattern(300_000))));
    t("keep-alive: 50 requests on one client socket", &|| {
        let mut c = Conn::open(x.proxy).map_err(e)?;
        for _ in 0..50 { want(&on(&mut c, "GET", &u("/bytes/1000"), "", b"")?, 200, Some(&pattern(1000)))?; }
        Ok(())
    });
    t("origin connections are reused", &|| {
        let before = x.sa.connections.load(Relaxed);
        let mut c = Conn::open(x.proxy).map_err(e)?;
        for _ in 0..30 { on(&mut c, "GET", &u("/bytes/10"), "", b"")?; }
        let n = x.sa.connections.load(Relaxed) - before;
        if n <= 16 { Ok(()) } else { Err(format!("{n} new origin connections for 30 requests")) }
    });
    t("truncated origin never looks complete", &|| match ask(x, "GET", &u("/truncated"), "", b"") {
        Err(_) => Ok(()),
        Ok(r) if r.h.status() == 502 => Ok(()),
        Ok(r) => Err(format!("looked complete: {} with {} bytes", r.h.line, r.body.len())),
    });
    t("origin that closes at once gives 502", &|| want(&ask(x, "GET", &u("/dead"), "", b"")?, 502, None));
    t("still serves after the failures", &|| want(&ask(x, "GET", &u("/bytes/5"), "", b"")?, 200, Some(&pattern(5))));
    t("origin 404 passes through", &|| want(&ask(x, "GET", &u("/nope"), "", b"")?, 404, None));
    t("conflicting Content-Length is refused", &|| match ask(x, "GET", &u("/bytes/5"), "Content-Length: 1\r\nContent-Length: 2\r\n", b"") {
        Err(_) => Ok(()), Ok(r) if r.h.status() == 400 => Ok(()), Ok(r) => Err(format!("got {}", r.h.line)),
    });
    t("Content-Length with chunked is refused", &|| match ask(x, "POST", &u("/echo"), "Content-Length: 4\r\nTransfer-Encoding: chunked\r\n", b"0\r\n\r\n") {
        Err(_) => Ok(()), Ok(r) if r.h.status() == 400 => Ok(()), Ok(r) => Err(format!("got {}", r.h.line)),
    });
    t("client that leaves mid-body releases the origin", &|| {
        let mut c = Conn::open(x.proxy).map_err(e)?;
        c.send(format!("GET {} HTTP/1.1\r\nHost: proxy.test\r\n\r\n", u("/bytes/20000000")).as_bytes()).map_err(e)?;
        let _ = c.head().map_err(e)?;
        drop(c);
        want(&ask(x, "GET", &u("/bytes/7"), "", b"")?, 200, Some(&pattern(7)))?;
        eventually("origin connections settle to the pool size", || x.sa.open.load(Relaxed) <= 130)
    });
}
/// Checks for proxies that forward methods, bodies and headers.
fn transparent(x: &Ctx, u: &dyn Fn(&str) -> String, out: &mut Vec<(String, R)>) {
    let mut t = |n: &str, f: &dyn Fn() -> R| out.push((n.into(), f()));
    t("POST bodies 0, 1, 65536, 1 MiB arrive intact", &|| {
        for n in [0usize, 1, 65536, 1 << 20] { let b = pattern(n); want(&ask(x, "POST", &u("/echo"), &format!("Content-Length: {n}\r\n"), &b)?, 200, Some(&b)).map_err(|m| format!("{n}: {m}"))?; }
        Ok(())
    });
    t("chunked POST arrives intact", &|| {
        let b = pattern(40_000);
        let mut w = vec![];
        for p in b.chunks(3001) { w.extend_from_slice(format!("{:x}\r\n", p.len()).as_bytes()); w.extend_from_slice(p); w.extend_from_slice(b"\r\n"); }
        w.extend_from_slice(b"0\r\n\r\n");
        want(&ask(x, "POST", &u("/echo"), "Transfer-Encoding: chunked\r\n", &w)?, 200, Some(&b))
    });
    t("PUT, PATCH, DELETE reach the origin", &|| {
        for m in ["PUT", "PATCH", "DELETE"] { let r = ask(x, m, &u("/echo"), "Content-Length: 2\r\n", b"hi")?; want(&r, 200, Some(b"hi"))?; if r.h.get("x-method") != Some(m) { return Err(format!("{m} arrived as {:?}", r.h.get("x-method"))); } }
        Ok(())
    });
    t("HEAD has headers and no body", &|| {
        let mut c = Conn::open(x.proxy).map_err(e)?;
        want(&on(&mut c, "HEAD", &u("/bytes/1000"), "", b"")?, 200, Some(b""))?;
        want(&on(&mut c, "GET", &u("/bytes/3"), "", b"")?, 200, Some(&pattern(3)))
    });
    t("204 has no body and keeps the connection", &|| {
        let mut c = Conn::open(x.proxy).map_err(e)?;
        want(&on(&mut c, "GET", &u("/empty"), "", b"")?, 204, None)?;
        want(&on(&mut c, "GET", &u("/bytes/3"), "", b"")?, 200, Some(&pattern(3)))
    });
    t("hop-by-hop headers stop at the proxy", &|| {
        let r = ask(x, "GET", &u("/headers"), "Accept: text/x\r\nX-App: 7\r\nConnection: X-Private\r\nX-Private: 1\r\nProxy-Authorization: secret\r\nTE: trailers\r\nUpgrade: h2c\r\n", b"")?;
        want(&r, 200, None)?;
        let seen = String::from_utf8_lossy(&r.body).into_owned();
        for bad in ["proxy-authorization", "te:", "upgrade:", "keep-alive:", "x-private:"] { if seen.lines().any(|l| l.starts_with(bad)) { return Err(format!("origin saw {bad}")); } }
        if !seen.contains("accept: text/x") { return Err(format!("Accept was lost: {seen:?}")); }
        if !seen.contains("x-app: 7") { return Err("a custom request header was lost".into()); }
        let cookies: Vec<_> = r.h.headers.iter().filter(|h| h.0.eq_ignore_ascii_case("set-cookie")).map(|h| h.1.as_str()).collect();
        if cookies != ["one=1", "two=2"] { return Err(format!("Set-Cookie became {cookies:?}")); }
        if r.h.get("x-custom") != Some("kept") { return Err("a custom response header was lost".into()); }
        if r.h.get("x-secret-hop").is_some() { return Err("client saw a header named by Connection".into()); }
        if r.h.get("etag") != Some("\"v1\"") { return Err("ETag was lost".into()); }
        Ok(())
    });
}
pub fn run(kind: &str, x: &Ctx) -> bool {
    let mut out: Vec<(String, R)> = vec![];
    match kind {
        "reverse" => {
            let u = |p: &str| format!("/a{p}");
            common(x, &u, &mut out);
            transparent(x, &u, &mut out);
            out.push(("prefix picks the origin".into(), (|| {
                for (p, n) in [("/a", "a"), ("/b", "b")] { let r = ask(x, "GET", &format!("{p}/bytes/4"), "", b"")?; want(&r, 200, Some(&pattern(4)))?; if r.h.get("x-origin") != Some(n) { return Err(format!("{p} went to {:?}", r.h.get("x-origin"))); } }
                Ok(())
            })()));
            out.push(("other paths are balanced over both origins".into(), (|| {
                let (a, b) = (x.sa.requests.load(Relaxed), x.sb.requests.load(Relaxed));
                for _ in 0..64 { want(&ask(x, "GET", "/bytes/4", "", b"")?, 200, Some(&pattern(4)))?; }
                let (a, b) = (x.sa.requests.load(Relaxed) - a, x.sb.requests.load(Relaxed) - b);
                if a >= 8 && b >= 8 { Ok(()) } else { Err(format!("a={a} b={b}")) }
            })()));
            out.push(("absolute-form is refused".into(), ask(x, "GET", "http://127.0.0.1:1/x", "", b"").and_then(|r| want(&r, 400, None))));
        }
        "forward" => {
            let u = |p: &str| format!("http://{}{p}", x.a);
            common(x, &u, &mut out);
            transparent(x, &u, &mut out);
            out.push(("origin-form is refused".into(), ask(x, "GET", "/bytes/4", "", b"").and_then(|r| want(&r, 400, None))));
            out.push(("ungranted address is refused with 403".into(), ask(x, "GET", &format!("http://{}/x", x.denied), "", b"").and_then(|r| want(&r, 403, None))));
            out.push(("CONNECT to an ungranted address is refused with 403".into(), ask(x, "CONNECT", &x.denied.to_string(), "", b"").and_then(|r| want(&r, 403, None))));
            out.push(("CONNECT carries HTTP both ways".into(), (|| {
                let mut c = tunnel(x, x.a, b"")?;
                for _ in 0..5 { want(&on(&mut c, "GET", "/bytes/70000", "", b"")?, 200, Some(&pattern(70_000)))?; }
                Ok(())
            })()));
            out.push(("CONNECT keeps bytes sent with the head".into(), (|| {
                let mut c = tunnel(x, x.raw, b"PING\n")?;
                if c.read_exact(5).map_err(e)? == b"PONG\n" { Ok(()) } else { Err("no PONG".into()) }
            })()));
            out.push(("CONNECT half-close: reply after the client finished sending".into(), (|| {
                let mut c = tunnel(x, x.raw, b"")?;
                let b = pattern(500_000);
                c.send(&b).map_err(e)?;
                c.s.shutdown(Shutdown::Write).map_err(e)?;
                if c.read_exact(13).map_err(e)? != b"total=500000\n" { return Err("wrong total".into()); }
                if c.at_end() { Ok(()) } else { Err("tunnel stayed open".into()) }
            })()));
        }
        _ => {
            let u = |p: &str| format!("/a{p}");
            common(x, &u, &mut out);
            transparent(x, &u, &mut out);
            out.push(("request filter refuses /private/ and unknown methods".into(), (|| {
                want(&ask(x, "GET", "/private/bytes/4", "", b"")?, 403, None)?;
                want(&ask(x, "OPTIONS", "/bytes/4", "", b"")?, 405, None)
            })()));
            out.push(("a GET fails over to the second peer".into(), ask(x, "GET", "/failover/bytes/9", "", b"").and_then(|r| want(&r, 200, Some(&pattern(9))))));
            out.push(("a POST is never repeated".into(), ask(x, "POST", "/failover/echo", "Content-Length: 2\r\n", b"hi").and_then(|r| want(&r, 502, None))));
        }
    }
    let bad = out.iter().filter(|r| r.1.is_err()).count();
    for (n, r) in &out { match r { Ok(()) => println!("ok    {n}"), Err(m) => println!("FAIL  {n}: {m}") } }
    println!("{kind}: {}/{} passed", out.len() - bad, out.len());
    bad == 0
}
fn tunnel(x: &Ctx, to: SocketAddr, first: &[u8]) -> Result<Conn, String> {
    let mut c = Conn::open(x.proxy).map_err(e)?;
    let mut m = format!("CONNECT {to} HTTP/1.1\r\nHost: {to}\r\n\r\n").into_bytes();
    m.extend_from_slice(first);
    c.send(&m).map_err(e)?;
    let h = c.head().map_err(e)?.ok_or("closed on CONNECT")?;
    if h.status() != 200 { return Err(h.line); }
    if h.get("content-length").is_some() || h.get("transfer-encoding").is_some() { return Err("framing headers on a CONNECT reply".into()); }
    Ok(c)
}
