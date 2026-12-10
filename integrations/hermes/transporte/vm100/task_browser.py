"""One disposable Chromium process per systemd request, including all popup targets."""
import os
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

CHROME = "/home/agente/.hermes/tools/chromium-1254/chrome-linux64/chrome"


@contextmanager
def task_browser():
    with tempfile.TemporaryDirectory(prefix="ceea-browser-") as profile:
        proc = subprocess.Popen([CHROME, "--headless", "--remote-debugging-port=0",
                                 "--remote-debugging-address=127.0.0.1",
                                 "--user-data-dir=" + profile, "--no-first-run",
                                 "--disable-background-networking", "about:blank"],
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, start_new_session=True,
                                env={**os.environ, "HOME": profile})
        try:
            port_file = Path(profile, "DevToolsActivePort")
            deadline = time.monotonic() + 15
            while proc.poll() is None and time.monotonic() < deadline:
                if port_file.exists():
                    ports = port_file.read_text().splitlines()
                    if ports and ports[0].isdigit():
                        yield "http://127.0.0.1:" + ports[0]
                        return
                time.sleep(0.05)
            raise RuntimeError("Chromium da estimativa indisponível")
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait()


if __name__ == "__main__":
    with task_browser() as endpoint:
        env = {**os.environ, "BROWSER_CDP_URL": endpoint, "BU_CDP_URL": endpoint,
               "CEEA_BROWSER_TASK": uuid.uuid4().hex}
        env.pop("BU_CDP_WS", None)
        sys.exit(subprocess.call([sys.executable, "-I", "/opt/ceea-pesquisador/pesquisa-publica.py"], env=env))
