"""Checagem prévia do Chrome de pesquisa: com o CDP fechado a estimativa termina em segundos."""
import json
import socket
import subprocess
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from runpy import run_path

HERE = Path(__file__).parent
check = run_path(str(HERE / "browser_check.py"))


def closed_port():
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def serve(handler):
    server = HTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class Version(BaseHTTPRequestHandler):
    body = {"Browser": "Chrome/140", "webSocketDebuggerUrl": "ws://127.0.0.1:9322/devtools/browser/x"}

    def do_GET(self):
        data = json.dumps(self.body).encode()
        self.send_response(200 if self.path == "/json/version" else 404)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


class Silent(Version):
    def do_GET(self):
        time.sleep(1.5)


class BrowserCheckTest(unittest.TestCase):
    def test_closed_port_is_unreachable_fast(self):
        started = time.monotonic()
        self.assertEqual(check["check_cdp"](f"http://127.0.0.1:{closed_port()}"), "unreachable")
        self.assertLess(time.monotonic() - started, 1.5)

    def test_live_chrome_passes(self):
        server = serve(Version)
        try:
            self.assertIsNone(check["check_cdp"](f"http://127.0.0.1:{server.server_port}"))
        finally:
            server.shutdown()

    def test_missing_websocket_is_invalid(self):
        class NoWs(Version):
            body = {"Browser": "Chrome/140"}
        server = serve(NoWs)
        try:
            self.assertEqual(check["check_cdp"](f"http://127.0.0.1:{server.server_port}"), "invalid")
        finally:
            server.shutdown()

    def test_silent_tunnel_respects_total_limit(self):
        server = serve(Silent)
        try:
            started = time.monotonic()
            self.assertEqual(check["check_cdp"](f"http://127.0.0.1:{server.server_port}", limit=0.5), "timeout")
            self.assertLess(time.monotonic() - started, 1.5)
        finally:
            server.shutdown()

    def test_rejects_non_http_or_credentials(self):
        self.assertEqual(check["check_cdp"]("ws://127.0.0.1:9322"), "invalid")
        self.assertEqual(check["check_cdp"]("http://user:pw@127.0.0.1:9322"), "invalid")

    def test_preflight_only_for_item_estimate(self):
        calls = []
        self.assertIsNone(check["preflight"]({"op": "search"}, lambda: calls.append(1) or "unreachable"))
        self.assertEqual(calls, [])
        answer = check["preflight"]({"op": "estimate_item", "key": "k1"}, lambda: "no_response")
        self.assertTrue(answer["browserUnavailable"] and answer["retryableFailure"])
        self.assertEqual(answer["key"], "k1")
        self.assertEqual(answer["analysisReason"], check["MESSAGE"])
        self.assertIn("10.0.0.59", answer["analysisReason"])
        event = answer["researchEvents"][0]
        self.assertEqual((event["stage"], event["code"], event["cause"]), ("execution", "browser_unavailable", "no_response"))
        self.assertIsNone(check["preflight"]({"op": "estimate_item"}, lambda: None))

    def test_script_answers_before_loading_hermes(self):
        """`python -I pesquisa-publica.py` com o Chrome fechado responde sem importar o Hermes."""
        env = {"PATH": "/usr/bin:/bin", "HERMES_HOME": str(HERE),
               "BROWSER_CDP_URL": f"http://127.0.0.1:{closed_port()}"}
        started = time.monotonic()
        done = subprocess.run([sys.executable, "-I", str(HERE / "pesquisa-publica.py")], cwd="/", env=env,
                              input=json.dumps({"op": "estimate_item", "key": "k2"}).encode(),
                              capture_output=True, timeout=15)
        self.assertLess(time.monotonic() - started, 5)
        self.assertEqual(done.returncode, 0, done.stderr[-400:])
        answer = json.loads(done.stdout)
        self.assertTrue(answer["browserUnavailable"])
        self.assertEqual(answer["researchEvents"][0]["code"], "browser_unavailable")


if __name__ == "__main__":
    unittest.main()
