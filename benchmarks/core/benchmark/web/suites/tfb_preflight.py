#!/usr/bin/env python3
"""Bounded loopback-only HTTP response preflight; never a performance score."""
import argparse
import http.client
import json
import io
import socket
import unittest
from email.utils import parsedate_to_datetime

LIMIT = 65536

def require(condition, message):
    if not condition:
        raise ValueError(message)

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result

def reject_constant(value):
    raise ValueError("nonfinite JSON: " + value)

def decode(body):
    return json.loads(body.decode("utf-8"), object_pairs_hook=unique_object,
                      parse_constant=reject_constant)

def world(value):
    require(isinstance(value, dict) and set(value) == {"id", "randomNumber"},
            "invalid World shape")
    for number in value.values():
        require(type(number) is int and 1 <= number <= 10000, "invalid World field")

def check(path, status, headers, body, count=None):
    require(status == 200, "non-200 response")
    require(0 < len(body) <= LIMIT, "invalid body size")
    require(bool(headers.get("server")), "missing Server")
    require(bool(headers.get("date")), "missing Date")
    require(parsedate_to_datetime(headers["date"]).tzinfo is not None, "invalid Date")
    require(headers.get("content-encoding", "identity").lower() == "identity",
            "compressed response")
    require(not (headers.get("content-length") and headers.get("transfer-encoding")),
            "ambiguous framing")
    if "content-length" in headers:
        require(headers["content-length"].isdigit() and
                int(headers["content-length"]) == len(body), "bad length")
    else:
        require(headers.get("transfer-encoding", "").lower() == "chunked",
                "missing framing")
    media = headers.get("content-type", "").split(";")[0].strip().lower()
    if path == "/plaintext":
        require(media == "text/plain" and body == b"Hello, World!", "bad plaintext")
        return
    require(media == "application/json", "bad JSON media type")
    value = decode(body)
    if path == "/json":
        require(value == {"message": "Hello, World!"}, "bad JSON response")
    elif path == "/db":
        world(value)
    elif path.startswith("/queries"):
        require(type(count) is int and isinstance(value, list) and
                len(value) == count, "wrong query count")
        for item in value:
            world(item)
    else:
        raise ValueError("unsupported path")

# HTTPResponse normally owns a per-response buffered file. Retain one stream
# across pipelined responses so read-ahead cannot discard the next response.
class SharedResponseStream:
    def __init__(self, stream):
        self.stream = stream

    def makefile(self, *args, **kwargs):
        return self

    def read(self, size=-1):
        return self.stream.read(size)

    def readline(self, size=-1):
        return self.stream.readline(size)

    def close(self):
        pass

def response_headers(response):
    headers = {}
    for name, value in response.getheaders():
        name = name.lower()
        if name in {"content-length", "transfer-encoding", "content-type",
                    "content-encoding", "server", "date"}:
            require(name not in headers, "duplicate response header")
        headers[name] = value
    return headers

def read_pipeline(stream, paths):
    shared = SharedResponseStream(stream)
    for index, path in enumerate(paths):
        response = http.client.HTTPResponse(shared, method="GET")
        try:
            response.begin()
            require(response.version == 11, "HTTP/1.1 required")
            require(not response.will_close or index == len(paths)-1,
                    "premature pipeline close")
            headers = response_headers(response)
            require(response.length is not None or response.chunked,
                    "pipeline requires self-delimiting response")
            body = response.read(LIMIT + 1)
            check(path, response.status, headers, body)
            require(response.isclosed(), "incomplete pipeline response")
        finally:
            response.close()

def pipeline(port):
    paths = ["/plaintext", "/json"] * 8
    # Only ordinary benchmark GETs on the explicitly local test server.
    requests = "".join(
        f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
        "Accept-Encoding: identity\r\n\r\n" for path in paths
    ).encode("ascii")
    with socket.create_connection(("127.0.0.1", port), timeout=10) as connection:
        connection.sendall(requests)
        with connection.makefile("rb") as stream:
            read_pipeline(stream, paths)
    print(f"PASS {len(paths)} ordered pipelined responses; not upstream admission")

def probe(port, database):
    cases = [("/plaintext", None), ("/json", None)] * 8
    if database:
        cases.extend([("/db", None), ("/queries", 1),
                      ("/queries?queries=invalid", 1), ("/queries?queries=0", 1),
                      ("/queries?queries=1", 1), ("/queries?queries=20", 20),
                      ("/queries?queries=501", 500)])
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    started = False
    original_socket = None
    try:
        for path, count in cases:
            if conn.sock is None and path == cases[0][0] and not started:
                conn.connect()
                original_socket = conn.sock
                started = True
            require(conn.sock is original_socket, "connection was not reused")
            conn.request("GET", path, headers={"Accept-Encoding": "identity"})
            response = conn.getresponse()
            headers = response_headers(response)
            body = response.read(LIMIT + 1)
            check(path, response.status, headers, body, count)
            require(conn.sock is original_socket and not response.will_close,
                    "server closed persistent HTTP connection")
    finally:
        conn.close()
    print(f"PASS {len(cases)} HTTP response checks; not upstream admission")

class Controls(unittest.TestCase):
    def response(self, path, body, count=None, status=200, **overrides):
        headers = {"server": "test", "date": "Tue, 01 Dec 2026 12:00:00 GMT",
                   "content-type": "text/plain" if path == "/plaintext" else "application/json",
                   "content-length": str(len(body))}
        headers.update(overrides)
        check(path, status, headers, body, count)

    def test_valid(self):
        self.response("/plaintext", b"Hello, World!")
        self.response("/json", b'{"message":"Hello, World!"}')
        self.response("/db", b'{"id":1,"randomNumber":10000}')
        for n in (1, 20, 500):
            self.response("/queries", json.dumps([{"id": 1, "randomNumber": 2}]*n).encode(), n)

    def test_pipeline(self):
        def wire(body, media, connection="keep-alive"):
            return (f"HTTP/1.1 200 OK\r\nServer: test\r\n"
                    f"Date: Tue, 01 Dec 2026 12:00:00 GMT\r\n"
                    f"Content-Type: {media}\r\nContent-Length: {len(body)}\r\n"
                    f"Connection: {connection}\r\n\r\n").encode() + body
        plain = wire(b"Hello, World!", "text/plain")
        js = wire(b'{"message":"Hello, World!"}', "application/json")
        read_pipeline(io.BytesIO((plain + js)*8), ["/plaintext", "/json"]*8)
        for content in (js+plain, plain+js[:-1], plain+plain,
                        wire(b"Hello, World!", "text/plain", "close")+js):
            with self.assertRaises((ValueError, http.client.HTTPException)):
                read_pipeline(io.BytesIO(content), ["/plaintext", "/json"])

    def test_invalid(self):
        cases = [
            ("/plaintext", b"wrong", None, 200, {}),
            ("/json", b'{"message":"Hello, World!"}', None, 500, {}),
            ("/json", b'{"message":"Hello, World!","message":"Hello, World!"}', None, 200, {}),
            ("/json", b'{"message":"Hello, World!","extra":1}', None, 200, {}),
            ("/db", b'{"id":true,"randomNumber":2}', None, 200, {}),
            ("/db", b'{"id":0,"randomNumber":2}', None, 200, {}),
            ("/db", b'{"id":1,"randomNumber":10001}', None, 200, {}),
            ("/db", b'{"id":1,"randomNumber":NaN}', None, 200, {}),
            ("/queries", b'[]', 1, 200, {}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"content-length": "1"}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"content-encoding": "gzip"}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"server": ""}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"date": ""}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"transfer-encoding": "chunked"}),
            ("/json", b'{"message":"Hello, World!"}', None, 200, {"content-type": "text/plain"}),
        ]
        for path, body, count, status, overrides in cases:
            with self.subTest(path=path, body=body, overrides=overrides):
                with self.assertRaises(ValueError):
                    self.response(path, body, count, status, **overrides)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--database", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        unittest.main(argv=["tfb_preflight"], verbosity=2)
    else:
        require(1 <= args.port <= 65535, "invalid port")
        probe(args.port, args.database)
        pipeline(args.port)
