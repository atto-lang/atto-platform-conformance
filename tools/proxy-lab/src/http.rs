//! Small blocking HTTP/1.1 reader and writer. Strict where a proxy could hide a fault.
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

pub struct Conn {
    pub s: TcpStream,
    buf: Vec<u8>,
    pos: usize,
}
#[derive(Debug, Clone, Default)]
pub struct Head {
    pub line: String,
    pub headers: Vec<(String, String)>,
}
impl Head {
    pub fn get(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|h| h.0.eq_ignore_ascii_case(name)).map(|h| h.1.as_str())
    }
    pub fn status(&self) -> u16 {
        self.line.split(' ').nth(1).and_then(|s| s.parse().ok()).unwrap_or(0)
    }
    pub fn close(&self) -> bool {
        self.get("connection").is_some_and(|v| v.eq_ignore_ascii_case("close"))
    }
}
fn bad(m: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, m.into())
}
impl Conn {
    pub fn open(a: SocketAddr) -> io::Result<Conn> {
        let s = TcpStream::connect_timeout(&a, Duration::from_secs(5))?;
        Conn::new(s)
    }
    pub fn new(s: TcpStream) -> io::Result<Conn> {
        s.set_nodelay(true)?;
        s.set_read_timeout(Some(Duration::from_secs(15)))?;
        s.set_write_timeout(Some(Duration::from_secs(15)))?;
        Ok(Conn { s, buf: Vec::with_capacity(70_000), pos: 0 })
    }
    pub fn buffered(&self) -> &[u8] {
        &self.buf[self.pos..]
    }
    fn fill(&mut self) -> io::Result<usize> {
        if self.pos == self.buf.len() {
            self.buf.clear();
            self.pos = 0;
        }
        let old = self.buf.len();
        self.buf.resize(old + 65536, 0);
        let n = self.s.read(&mut self.buf[old..]);
        self.buf.truncate(old + *n.as_ref().unwrap_or(&0));
        n
    }
    /// None on a clean end before any byte.
    pub fn head(&mut self) -> io::Result<Option<Head>> {
        loop {
            if let Some(i) = self.buffered().windows(4).position(|w| w == b"\r\n\r\n") {
                let t = std::str::from_utf8(&self.buffered()[..i]).map_err(|_| bad("head not UTF-8"))?.to_string();
                self.pos += i + 4;
                let mut l = t.split("\r\n");
                let line = l.next().unwrap_or("").to_string();
                let mut headers = vec![];
                for h in l {
                    let (n, v) = h.split_once(':').ok_or_else(|| bad("bad header"))?;
                    headers.push((n.to_string(), v.trim().to_string()));
                }
                return Ok(Some(Head { line, headers }));
            }
            if self.buffered().len() > 65536 {
                return Err(bad("head too large"));
            }
            if self.fill()? == 0 {
                return if self.buffered().is_empty() { Ok(None) } else { Err(bad("end inside head")) };
            }
        }
    }
    fn take(&mut self, mut n: usize, out: &mut dyn FnMut(&[u8])) -> io::Result<()> {
        while n > 0 {
            if self.buffered().is_empty() && self.fill()? == 0 {
                return Err(bad(format!("truncated: {n} bytes missing")));
            }
            let k = n.min(self.buffered().len());
            out(&self.buf[self.pos..self.pos + k]);
            self.pos += k;
            n -= k;
        }
        Ok(())
    }
    fn line(&mut self) -> io::Result<String> {
        loop {
            if let Some(i) = self.buffered().windows(2).position(|w| w == b"\r\n") {
                let t = String::from_utf8_lossy(&self.buffered()[..i]).into_owned();
                self.pos += i + 2;
                return Ok(t);
            }
            if self.fill()? == 0 {
                return Err(bad("truncated chunk line"));
            }
        }
    }
    pub fn body(&mut self, h: &Head, no_body: bool, out: &mut dyn FnMut(&[u8])) -> io::Result<()> {
        if no_body {
            return Ok(());
        }
        if h.get("transfer-encoding").is_some_and(|v| v.eq_ignore_ascii_case("chunked")) {
            if h.get("content-length").is_some() {
                return Err(bad("both length and chunked"));
            }
            loop {
                let n = usize::from_str_radix(self.line()?.split(';').next().unwrap_or(""), 16).map_err(|_| bad("chunk size"))?;
                if n == 0 {
                    while !self.line()?.is_empty() {}
                    return Ok(());
                }
                self.take(n, out)?;
                if !self.line()?.is_empty() {
                    return Err(bad("chunk delimiter"));
                }
            }
        }
        match h.get("content-length") {
            Some(v) => self.take(v.parse().map_err(|_| bad("length"))?, out),
            None => Ok(()),
        }
    }
    pub fn read_exact(&mut self, n: usize) -> io::Result<Vec<u8>> {
        let mut v = Vec::with_capacity(n);
        self.take(n, &mut |b| v.extend_from_slice(b))?;
        Ok(v)
    }
    pub fn at_end(&mut self) -> bool {
        self.buffered().is_empty() && matches!(self.fill(), Ok(0) | Err(_))
    }
    pub fn send(&mut self, b: &[u8]) -> io::Result<()> {
        self.s.write_all(b)
    }
}
