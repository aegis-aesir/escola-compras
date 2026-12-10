"""Checagem prévia do Chrome de pesquisa (CDP) antes de qualquer etapa da estimativa.

Roda antes do Google, do TinyFish e dos catálogos. Só usa a biblioteca padrão para poder
executar antes de carregar o Hermes: com o Chrome fora do ar a resposta sai em segundos."""
import json
import os
import socket
import threading
from datetime import datetime, timezone
from http.client import HTTPConnection, HTTPException
from urllib.parse import urlsplit

MESSAGE = ("Navegador do Windows-11-Work indisponível (10.0.0.59). "
           "Ligue a VM ou abra o Chrome de pesquisa.")
DEFAULT_URL = "http://127.0.0.1:9322"
LIMIT_SECONDS = 3.0
# Causas sem texto livre: o Site só aceita estes códigos.
CAUSES = ("unreachable", "no_response", "timeout", "invalid")


def cdp_url(env=None):
    env = os.environ if env is None else env
    return env.get("BROWSER_CDP_URL") or env.get("BU_CDP_URL") or DEFAULT_URL


def _probe(host, port, limit, connect):
    conn = connect(host, port, timeout=limit)
    try:
        conn.request("GET", "/json/version", headers={"Host": "127.0.0.1"})
        response = conn.getresponse()
        if response.status != 200:
            return "invalid"
        body = json.loads(response.read(65536) or b"{}")
        ws = body.get("webSocketDebuggerUrl") if isinstance(body, dict) else None
        return None if isinstance(ws, str) and ws.startswith(("ws://", "wss://")) else "invalid"
    finally:
        conn.close()


def check_cdp(url=None, limit=LIMIT_SECONDS, connect=HTTPConnection):
    """None quando o Chrome responde com webSocketDebuggerUrl; senão a causa (CAUSES).

    O limite é total (conexão, envio e leitura): a sondagem roda numa thread com prazo."""
    parsed = urlsplit(url or cdp_url())
    if parsed.scheme != "http" or not parsed.hostname or parsed.username or parsed.password:
        return "invalid"
    outcome = ["timeout"]

    def run():
        try:
            outcome[0] = _probe(parsed.hostname, parsed.port or 80, limit, connect)
        except (socket.timeout, TimeoutError):
            outcome[0] = "timeout"
        except (ConnectionResetError, BrokenPipeError, HTTPException):
            # Túnel aceitou a conexão, mas nada responde do outro lado (Chrome fechado).
            outcome[0] = "no_response"
        except (ValueError, UnicodeDecodeError):
            outcome[0] = "invalid"
        except OSError:
            # Recusada ou sem rota: túnel do CT 104 fora do ar (VM desligada ou sem rede).
            outcome[0] = "unreachable"

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    worker.join(limit)
    return "timeout" if worker.is_alive() else outcome[0]


def unavailable_response(data, cause):
    """Resposta curta que a ponte entende como navegador indisponível (sem gastar tentativas)."""
    at = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    message = ("Chromium público da VM do pesquisador indisponível."
               if os.environ.get("CEEA_REMOTE_RESEARCH") == "1" else MESSAGE)
    return {"key": data.get("key"), "offers": [], "candidates": [], "retryableFailure": True,
            "browserUnavailable": True, "analysisReason": message,
            "researchEvents": [{"stage": "execution", "code": "browser_unavailable", "round": "exact",
                                "at": at, "cause": cause if cause in CAUSES else "invalid"}]}


def preflight(data, check=check_cdp):
    """Só a estimativa por item usa o navegador; as demais operações seguem como antes."""
    if not isinstance(data, dict) or data.get("op") != "estimate_item":
        return None
    cause = check()
    return unavailable_response(data, cause) if cause else None
