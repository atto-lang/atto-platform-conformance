//! proxy-lab: origin, load generator and wire checks for the Atto proxies. Loopback only.
mod cpu; mod http; mod load; mod origin; mod wire;
use std::net::SocketAddr;
use std::process::{exit, Child, Command, Stdio};
use std::time::{Duration, Instant};

const USAGE: &str = "proxy-lab origin [--a ADDR] [--b ADDR] [--raw ADDR]
proxy-lab wire reverse|forward|pingora --proxy ADDR [--a ADDR] [--b ADDR] [--raw ADDR] [--denied ADDR] [-- PROXY COMMAND...]
proxy-lab load --proxy ADDR --target T --size N [--clients 64] [--secs 5] [--warm 0.5] [--fresh] [--tunnel ADDR] [--halfway SHELL_COMMAND] [--with-origin] [-- PROXY COMMAND...]
A proxy command is started first and stopped at the end.
--halfway runs a command under load (a hot upgrade) and then requires two X-Proxy-Version values and no failed request.";

struct Args(Vec<String>);
impl Args {
    fn get(&self, n: &str) -> Option<&str> { self.0.iter().position(|a| a == n).and_then(|i| self.0.get(i + 1)).map(|s| s.as_str()) }
    fn has(&self, n: &str) -> bool { self.0.iter().any(|a| a == n) }
    fn num<T: std::str::FromStr>(&self, n: &str, d: T) -> T { match self.get(n) { None => d, Some(s) => s.parse().unwrap_or_else(|_| die(&format!("bad {n}"))) } }
    fn addr(&self, n: &str, d: &str) -> SocketAddr {
        let a: SocketAddr = self.get(n).unwrap_or(d).parse().unwrap_or_else(|_| die(&format!("bad {n}")));
        if !a.ip().is_loopback() { die("loopback only") }
        a
    }
}
fn die(m: &str) -> ! { eprintln!("{m}\n{USAGE}"); exit(2) }
struct Proxy(Child);
impl Drop for Proxy {
    fn drop(&mut self) {
        let _ = Command::new("kill").arg(self.0.id().to_string()).status();
        let t = Instant::now();
        while t.elapsed() < Duration::from_secs(8) { if let Ok(Some(_)) = self.0.try_wait() { return; } std::thread::sleep(Duration::from_millis(20)); }
        eprintln!("warning: the proxy did not stop within 8 s");
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn launch(cmd: &[String], at: SocketAddr) -> Option<Proxy> {
    if cmd.is_empty() { return None; }
    if std::net::TcpStream::connect(at).is_ok() { die("something already listens on the proxy address") }
    let mut p = Proxy(Command::new(&cmd[0]).args(&cmd[1..]).stdout(Stdio::null()).spawn().unwrap_or_else(|e| die(&format!("cannot start the proxy: {e}"))));
    let t = Instant::now();
    loop {
        if std::net::TcpStream::connect(at).is_ok() { return Some(p); }
        if let Ok(Some(s)) = p.0.try_wait() { die(&format!("the proxy stopped early: {s}")) }
        if t.elapsed() > Duration::from_secs(40) { drop(p); die("the proxy never listened") }
        std::thread::sleep(Duration::from_millis(20));
    }
}
fn main() {
    let mut v: Vec<String> = std::env::args().skip(1).collect();
    let cmd = match v.iter().position(|a| a == "--") { Some(i) => { let c = v.split_off(i + 1); v.pop(); c } None => vec![] };
    let mode = v.first().cloned().unwrap_or_default();
    let a = Args(v);
    let origins = || {
        let f = |r: std::io::Result<_>| r.unwrap_or_else(|e| die(&format!("cannot start an origin: {e}")));
        let s = (f(origin::start(a.addr("--a", "127.0.0.1:18181"), "a")), f(origin::start(a.addr("--b", "127.0.0.1:18182"), "b")));
        origin::start_raw(a.addr("--raw", "127.0.0.1:18183")).unwrap_or_else(|e| die(&format!("cannot start the raw origin: {e}")));
        s
    };
    let ok = match mode.as_str() {
        "origin" => { let _s = origins(); println!("ready"); loop { std::thread::park() } }
        "wire" => {
            let kind = a.0.get(1).cloned().unwrap_or_default();
            if !["reverse", "forward", "pingora"].contains(&kind.as_str()) { die("unknown proxy kind") }
            let (sa, sb) = origins();
            let proxy = a.addr("--proxy", "");
            let guard = launch(&cmd, proxy);
            let r = wire::run(&kind, &wire::Ctx { proxy, a: a.addr("--a", "127.0.0.1:18181"), raw: a.addr("--raw", "127.0.0.1:18183"), denied: a.addr("--denied", "127.0.0.1:18184"), sa, sb });
            drop(guard);
            r
        }
        "load" => {
            let _s = a.has("--with-origin").then(origins);
            let addr = a.addr("--proxy", "");
            let guard = launch(&cmd, addr);
            let r = load::run(load::Job { addr, target: a.get("--target").unwrap_or_else(|| die("--target")).into(), host: addr.to_string(), size: a.num("--size", 0), clients: a.num("--clients", 64), secs: a.num("--secs", 5.0), warm: a.num("--warm", 0.5), fresh: a.has("--fresh"), tunnel: a.get("--tunnel").map(Into::into), halfway: a.get("--halfway").map(Into::into), pid: guard.as_ref().map(|p| p.0.id()) });
            drop(guard);
            r
        }
        _ => die("unknown command"),
    };
    exit(if ok { 0 } else { 1 })
}
