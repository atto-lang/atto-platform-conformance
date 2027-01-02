# proxy-lab

Checks and measures HTTP proxies on one machine: their wire behaviour, their speed, and whether they keep
serving while their code is replaced. It is plain Rust with no dependencies, and it only talks to loopback.

Used for the three Atto proxies:
[reverse](https://github.com/atto-poc/atto-reverse-proxy-demo.atto),
[forward](https://github.com/atto-poc/atto-forward-proxy-demo.atto) and
[Pingora-style](https://github.com/atto-poc/atto-pingora-clone.atto).

```sh
cargo build --release
L=target/release/proxy-lab

# Wire checks. Everything after -- starts the proxy; leave it out if the proxy already runs.
$L wire reverse --proxy 127.0.0.1:18180 -- ./reverse-proxy
$L wire forward --proxy 127.0.0.1:18190 -- ./forward-proxy
$L wire pingora --proxy 127.0.0.1:18185 -- ./pingora-proxy

# Load. Every body is compared byte for byte, and any difference counts as an error.
$L load --proxy 127.0.0.1:18180 --target /a/bytes/1024 --size 1024 --with-origin -- ./reverse-proxy

# Hot upgrade: run a command halfway through. Passes only with two X-Proxy-Version values and no errors.
$L load ... --halfway './swap-the-worker'
```

Ports 18181 to 18183 are the tool's own origins. Nothing listens on 18184, so it stands for an origin that is down.
The exit code is 0 only when every check passed, or when a load run had no errors.

## Comparing proxies

`compare.sh` runs several proxies in turn, round by round, and prints the median for each. Each line of its input is
a name, an address and a command, separated by tabs, and if needed a warm-up time in seconds for that proxy:

```sh
printf 'nginx\t127.0.0.1:18180\t./nginx.sh 4\nours\t127.0.0.1:18180\t./reverse-proxy\n' | ./compare.sh
```

`ROUNDS` (3), `SECS` (3), `WARM` (0.5, seconds of load before measuring), `CLIENTS` (64), `SIZES` ("1024 65536") and `TARGET` (`/a`) can be set in the environment.

`build-atto.sh` builds the three Atto proxies with one of the five compilers and writes a start script for each.
`upgrade-atto.sh` then replaces the worker of the running reverse proxy under load.

`reference-pingora/` is a minimal proxy on the real Pingora library and `nginx.conf` is a matching nginx setup.

## Reading the numbers

- Compare only results from the same run. The load generator and the origin share the machine with the proxy, so
  the figures are not the most a proxy can do.
- The load is closed-loop: each client waits for its answer before it asks again. A stalled proxy is
  therefore asked less often, and the high percentiles look better than they would with a fixed arrival rate.
- CPU per request covers the proxy and its child processes. It is measured on Linux only.
- Give the JVM backends a warm-up of 30 seconds, or the numbers mostly show compilation.
- The references do less work than a full setup would. They have no access log, TLS or filters.
