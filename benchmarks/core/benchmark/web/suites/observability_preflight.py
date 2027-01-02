#!/usr/bin/env python3
"""Loopback response checks against pinned Vert.x contract; not cache/telemetry proof."""
import argparse
import http.client
import json
import unittest

LIMIT = 65536

def fetch(port, path):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        connection.request("GET", path, headers={"Accept-Encoding": "identity"})
        response = connection.getresponse()
        return (response.status, response.getheader("Content-Type", ""),
                response.getheader("Content-Encoding", "identity"),
                response.read(LIMIT + 1))
    finally:
        connection.close()

def validate(response, framework, ready=False):
    status, media, encoding, body = response
    if status != 200 or encoding.lower() != "identity" or not 0 < len(body) <= LIMIT:
        raise ValueError("invalid status, encoding or body size")
    media = media.split(";")[0].strip().lower()
    if ready:
        if media != "text/plain" or body != b"UP":
            raise ValueError("invalid readiness")
    else:
        if media != "application/json":
            raise ValueError("invalid JSON media type")
        value = json.loads(body.decode("utf-8"))
        if type(value) is not str or value != f"Hello from {framework} reactive REST value-1":
            raise ValueError("incorrect framework response")

class Controls(unittest.TestCase):
    def test_good(self):
        for framework in ("Vertx", "Atto"):
            validate((200, "application/json; charset=UTF-8", "identity",
                      json.dumps(f"Hello from {framework} reactive REST value-1").encode()), framework)
        validate((200, "text/plain", "identity", b"UP"), "Atto", True)

    def test_bad(self):
        good = b'"Hello from Atto reactive REST value-1"'
        for response in [(500, "application/json", "identity", good),
                         (200, "text/plain", "identity", good),
                         (200, "application/json", "gzip", good),
                         (200, "application/json", "identity", b'"Hello from Vertx reactive REST value-1"'),
                         (200, "application/json", "identity", b'"Hello from Atto reactive REST value-2"'),
                         (200, "application/json", "identity", b'{}'),
                         (200, "application/json", "identity", b''),
                         (200, "application/json", "identity", b'x'*(LIMIT+1)),
                         (200, "application/json", "identity", good+b' false')]:
            with self.subTest(status=response[0], length=len(response[3])):
                with self.assertRaises(ValueError):
                    validate(response, "Atto")
        with self.assertRaises(ValueError):
            validate((200, "text/plain", "identity", b"DOWN"), "Atto", True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--reference-port", type=int)
    parser.add_argument("--candidate-port", type=int)
    args = parser.parse_args()
    if args.self_test:
        unittest.main(argv=["observability_preflight"], verbosity=2)
    else:
        ports = (args.reference_port, args.candidate_port)
        if any(p is None or not 1 <= p <= 65535 for p in ports) or ports[0] == ports[1]:
            parser.error("two distinct local ports are required")
        for port, framework in zip(ports, ("Vertx", "Atto")):
            validate(fetch(port, "/ready"), framework, True)
            for _ in range(8):
                validate(fetch(port, "/hello/reactive"), framework)
        print("PASS 18 local response checks; cache/telemetry parity NOT established")
