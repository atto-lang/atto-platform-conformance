//! The smallest proxy on Cloudflare's Pingora: one listener, two origins. Used only as a benchmark reference.
use async_trait::async_trait;
use pingora::prelude::*;

struct Proxy;
#[async_trait]
impl ProxyHttp for Proxy {
    type CTX = ();
    fn new_ctx(&self) {}
    async fn upstream_peer(&self, s: &mut Session, _: &mut ()) -> Result<Box<HttpPeer>> {
        let b = s.req_header().uri.path().starts_with("/b/");
        Ok(Box::new(HttpPeer::new(if b { "127.0.0.1:18182" } else { "127.0.0.1:18181" }, false, String::new())))
    }
}
fn main() {
    let threads = std::env::var("THREADS").ok().and_then(|s| s.parse().ok()).unwrap_or(4);
    let mut conf = pingora::server::configuration::ServerConf::default();
    conf.threads = threads;
    conf.upstream_keepalive_pool_size = 128;
    let mut server = Server::new_with_opt_and_conf(None, conf);
    server.bootstrap();
    let mut svc = http_proxy_service(&server.configuration, Proxy);
    svc.add_tcp("127.0.0.1:18180");
    server.add_service(svc);
    server.run_forever();
}
