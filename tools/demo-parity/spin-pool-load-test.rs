// Test the exact standalone load client without changing its source or binary.
include!("spin-pool-load.rs");

// Retain the production entrypoint and its transitive functions in this test build.
const _: fn() -> Result<(), Box<dyn std::error::Error>> = main;

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    const REQUIRED: &str = "Content-Length: 3\r\nX-Actor-Mode: shared\r\nX-Work-Verified: 1\r\n";
    const VALID_BODY: &[u8] = b"ok\n";

    fn request(mode: &str) -> Vec<u8> {
        format!("GET /pooled/{mode} HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n").into_bytes()
    }

    fn response(headers: &str, body: &[u8]) -> Vec<u8> {
        let mut wire = format!("HTTP/1.1 200 OK\r\n{headers}\r\n").into_bytes();
        wire.extend_from_slice(body);
        wire
    }

    fn set_timeouts(stream: &TcpStream) {
        let timeout = Some(Duration::from_secs(2));
        stream.set_read_timeout(timeout).unwrap();
        stream.set_write_timeout(timeout).unwrap();
    }

    fn exchange(wire: &[u8], mode: &str) -> io::Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let request = request(mode);
        thread::scope(|scope| {
            let peer = scope.spawn(|| {
                let (mut socket, _) = listener.accept().unwrap();
                set_timeouts(&socket);
                let mut received = vec![0; request.len()];
                socket.read_exact(&mut received).unwrap();
                assert_eq!(received, request);
                socket.write_all(wire).unwrap();
            });
            let socket = TcpStream::connect(address).unwrap();
            set_timeouts(&socket);
            let result = verify_response(&mut BufReader::new(socket), &request, mode);
            peer.join().unwrap();
            result
        })
    }

    fn rejected(wire: &[u8], message: &str) {
        let error = exchange(wire, "shared").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidData, "{error}");
        assert!(error.to_string().contains(message), "expected {message:?}, got {error}");
    }

    #[test]
    fn reads_two_exact_responses_on_one_real_connection() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let request = request("isolated");
        let response = response(
            "cOnTeNt-LeNgTh: 3\r\nx-actor-mode: isolated\r\nX-WORK-VERIFIED: 1\r\nX-Unrelated: value\r\n",
            VALID_BODY,
        );
        thread::scope(|scope| {
            let peer = scope.spawn(|| {
                let (mut socket, _) = listener.accept().unwrap();
                set_timeouts(&socket);
                let mut received = vec![0; request.len()];
                for _ in 0..2 {
                    socket.read_exact(&mut received).unwrap();
                    assert_eq!(received, request);
                    socket.write_all(&response).unwrap();
                }
            });
            let socket = TcpStream::connect(address).unwrap();
            set_timeouts(&socket);
            let mut client = BufReader::new(socket);
            for _ in 0..2 {
                verify_response(&mut client, &request, "isolated").unwrap();
            }
            peer.join().unwrap();
        });
    }

    #[test]
    fn rejects_duplicate_or_conflicting_authoritative_headers() {
        for (extra, diagnostic) in [
            ("content-length: 3\r\n", "invalid or duplicate content length"),
            ("CONTENT-LENGTH: 4\r\n", "invalid or duplicate content length"),
            ("x-actor-mode: shared\r\n", "incorrect or duplicate actor mode"),
            ("X-ACTOR-MODE: isolated\r\n", "incorrect or duplicate actor mode"),
            ("x-work-verified: 1\r\n", "cooperative actor checkpoint not verified"),
            ("X-WORK-VERIFIED: 0\r\n", "cooperative actor checkpoint not verified"),
            ("Transfer-Encoding: chunked\r\n", "unexpected transfer encoding"),
            ("Connection: close\r\n", "persistent connection closed by server"),
        ] {
            rejected(&response(&format!("{REQUIRED}{extra}"), VALID_BODY), diagnostic);
        }
    }

    #[test]
    fn rejects_missing_and_incorrect_framing_or_actor_proof() {
        for (header, diagnostic) in [
            ("Content-Length: 3\r\nX-Actor-Mode: shared\r\n", "missing required response framing or actor proof"),
            ("Content-Length: 3\r\nX-Work-Verified: 1\r\n", "missing required response framing or actor proof"),
            ("X-Actor-Mode: shared\r\nX-Work-Verified: 1\r\n", "missing required response framing or actor proof"),
            ("Content-Length: 2\r\nX-Actor-Mode: shared\r\nX-Work-Verified: 1\r\n", "invalid or duplicate content length"),
            ("Content-Length: 3\r\nX-Actor-Mode: isolated\r\nX-Work-Verified: 1\r\n", "incorrect or duplicate actor mode"),
            ("Content-Length: 3\r\nX-Actor-Mode: shared\r\nX-Work-Verified: 0\r\n", "cooperative actor checkpoint not verified"),
        ] {
            rejected(&response(header, VALID_BODY), diagnostic);
        }
    }

    #[test]
    fn rejects_malformed_truncated_or_over_budget_headers() {
        rejected(b"HTTP/1.1 503 Service Unavailable\r\n\r\n", "expected HTTP/1.1 200");
        rejected(b"", "empty means EOF");
        rejected(b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n", "response ended before complete headers");
        rejected(&response(&format!("{REQUIRED}Missing-Colon\r\n"), VALID_BODY), "malformed response header");
        rejected(&response(&format!("{REQUIRED}Bad-Line: value\n"), VALID_BODY), "malformed response header");
        let large = format!("{REQUIRED}X-Large: {}\r\n", "x".repeat(16 * 1024));
        rejected(&response(&large, VALID_BODY), "response header budget exceeded");
    }

    #[test]
    fn rejects_invalid_and_truncated_response_bodies() {
        rejected(&response(REQUIRED, b"no\n"), "incorrect response bytes");
        rejected(&response(REQUIRED, b"ok\r"), "incorrect response bytes");
        let error = exchange(&response(REQUIRED, b"ok"), "shared").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::UnexpectedEof);
    }

    #[test]
    fn timeline_excludes_warmup_and_drain_and_preserves_zeroes() {
        let start = Instant::now() + Duration::from_secs(1);
        let ms = Duration::from_millis;
        let mut row = ResultRow::default();
        let deadline = start + ms(3000);
        row.record(start - ms(2), start + ms(1), start, deadline);
        row.record(start + ms(990), start + ms(1000), start, deadline);
        row.record(start + ms(2998), deadline, start, deadline);
        row.record(start + ms(2999), deadline + ms(1), start, deadline);
        assert_eq!((row.warmup, row.completed, row.drained), (1, 2, 1));
        assert_eq!(row.completed_by_second, vec![0, 1, 1]);
        let mut other = ResultRow::default();
        other.record(start, start + ms(50), start, deadline);
        assert!(summarize(vec![row, other], 3000).unwrap()
            .contains("\"completed_by_second\":[1, 1, 1]"));
        let mut partial = ResultRow::default();
        partial.record(start, start + ms(1001), start, start + ms(1001));
        assert_eq!(partial.completed_by_second, vec![0, 1]);
        assert!(summarize(vec![partial], 1000).is_err());
    }

    #[test]
    fn summary_preserves_completed_and_drain_boundary_counts() {
        let row = ResultRow {
            warmup: 2,
            completed: 3,
            drained: 1,
            completed_by_second: vec![3],
            latencies_ns: vec![4_000_000, 1_000_000, 3_000_000, 2_000_000],
        };
        let report = summarize(vec![row], 1000).unwrap();
        assert!(report.contains("\"warmup_requests\":2,\"measured_completed\":3,\"drained_after_deadline\":1,\"verified_total\":6,\"latency_samples\":4,\"requests_per_second\":3.000"));
        assert!(report.contains("\"p50_ms\":2.000000,\"p95_ms\":4.000000"));
        let inconsistent = ResultRow { completed: 1, ..Default::default() };
        assert_eq!(summarize(vec![inconsistent], 1000).unwrap_err().kind(), io::ErrorKind::InvalidData);
        assert_eq!(summarize(vec![ResultRow::default()], 1000).unwrap_err().kind(), io::ErrorKind::InvalidData);
    }
}
