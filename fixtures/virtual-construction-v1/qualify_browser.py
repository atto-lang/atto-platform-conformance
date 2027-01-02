"""Compile and run the same attached-struct sources in Node and Chromium."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from qualify_structs import records
from static_overloads import expanded, fingerprint


DRIVER = Path(__file__).with_name('struct_guest.mjs')
DETAILS = {
    'empty-shape': 'field count mismatch', 'wrong-field': 'shape field type mismatch',
    'label-twice': 'duplicate argument', 'self': 'self unavailable in default',
    'cycle': 'unknown parameter', 'wrong-type': 'default type mismatch',
    'missing': 'constructor branches initialize different fields',
    'repeated': 'duplicate constructor initialization', 'escape': 'constructor self escape',
    'self-read': 'constructor read before initialization', 'duplicate': 'duplicate constructor',
}


def verify(items, rows):
    if not isinstance(rows, list) or len(rows) != len(items):
        raise ValueError(('unexpected guest response', str(rows)[:150]))
    reasons = {key: why for key, _, _, why in records()}
    for (key, _, expected), row in zip(items, rows):
        if isinstance(expected, int):
            if row != ['return', str(expected)]:
                raise ValueError((key, expected, row))
            continue
        if key in reasons:
            reason = reasons[key] or {'E_DUPLICATE':'duplicate constructor',
                                      'E_STRUCT_INIT':'constructor delegation cycle',
                                      'E_AMBIGUOUS':'ambiguous overload'}[expected]
        elif key == 'initialization/cycle':
            reason = 'constructor delegation cycle'
        else:
            reason = DETAILS[key.split('/')[-1]]
        if (row[0] != 'reject' or not (reason in row[1] or
                (reason == 'missing argument' and 'missing required parameter' in row[1]))):
            raise ValueError((key, reason, row))


def browser(compiler, payload):
    binary = os.getenv('CHROME') or shutil.which('google-chrome') or shutil.which('chromium')
    if not binary:
        raise SystemExit('A Chromium browser is required')
    routes = {
        '/': ('text/html', b'<!doctype html><script type="module" src="/struct_guest.mjs"></script>'),
        '/inputs': ('application/json', payload),
        '/struct_guest.mjs': ('text/javascript', DRIVER.read_bytes()),
    }
    for name in ['attached-struct-v1.mjs', 'contextual-struct-construction.mjs', 'parametric-bundle.mjs']:
        routes['/' + name] = ('text/javascript', (compiler / name).read_bytes())
    done, results = threading.Event(), []

    class Served(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path not in routes:
                return self.send_error(404)
            kind, data = routes[self.path]
            self.send_response(200)
            self.send_header('Content-Type', kind + '; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            length = int(self.headers.get('Content-Length', '0'))
            if (self.path != '/result' or self.headers.get('Origin') != origin
                    or not 0 < length <= 1_048_576):
                return self.send_error(400)
            results.append(json.loads(self.rfile.read(length)))
            self.send_response(204)
            self.end_headers()
            done.set()

    with ThreadingHTTPServer(('127.0.0.1', 0), Served) as server, tempfile.TemporaryDirectory() as temp:
        origin = 'http://127.0.0.1:' + str(server.server_port)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with subprocess.Popen([binary, '--headless', '--disable-gpu', '--no-first-run',
                                   '--user-data-dir=' + temp, origin + '/'],
                                  stdout=subprocess.DEVNULL) as chrome:
                try:
                    for _ in range(240):
                        if done.wait(0.5):
                            return results[0]
                        if chrome.poll() is not None:
                            raise RuntimeError(('early browser exit', chrome.returncode))
                    raise TimeoutError('no browser response')
                finally:
                    chrome.terminate()
                    try:
                        chrome.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        chrome.kill()
        finally:
            server.shutdown()


if __name__ == '__main__':
    directory = Path(sys.argv[1]).resolve(strict=True)
    items = expanded()
    data = json.dumps([(source.decode(), dict(omissionDefaults=True,
                      genericOverloads=k.startswith('generic-overloads/') or k == 'extra/generic-method',
                      constructorDelegation=k.startswith('overloads/') or k == 'initialization/cycle'))
                       for k, source, _ in items]).encode()
    node = json.loads(subprocess.check_output(['node', DRIVER, directory / 'attached-struct-v1.mjs'],
                                              input=data, timeout=90))
    verify(items, node)
    print('Node', len(items), fingerprint(items), flush=True)
    chromium = browser(directory, data)
    verify(items, chromium)
    if chromium != node:
        raise ValueError('Node and Chromium disagree on a result or diagnostic')
    print('Chromium', len(items), fingerprint(items))
