"""Login sob demanda nas lojas cadastradas, sem script por site.

Fluxo: abrir o produto numa aba própria do mesmo navegador (mesmos cookies), detectar que o preço
exige login, validar origem e destino do formulário, pedir ao cofre que entregue usuário e senha
pela entrada padrão a um processo preenchedor (este mesmo arquivo com --preencher), enviar o
formulário, confirmar o login e voltar ao produto.

Segurança: o segredo só existe no processo preenchedor e no parâmetro de Input.insertText enviado ao
navegador local. Nada aqui registra parâmetros do protocolo, valores de campos ou capturas de tela.
Nenhum clique em carrinho, checkout ou conta: o único envio é o do formulário de login validado.
"""
import base64
import json
import os
import re
import socket
import struct
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

# Códigos estáveis (evento stage="login") e mensagens em português para o motivo da pesquisa.
LOGIN_NOT_NEEDED = "login_not_needed"
SESSION_REUSED = "session_reused"
LOGIN_OK = "login_ok"
LOGIN_NO_CREDENTIAL = "login_no_credential"
LOGIN_BLOCKED = "login_blocked_captcha_2fa"
LOGIN_REFUSED_ORIGIN = "login_refused_origin"
LOGIN_AMBIGUOUS = "login_ambiguous_credential"
LOGIN_FAILED = "login_failed"
MESSAGES = {
    LOGIN_NOT_NEEDED: "login não necessário",
    SESSION_REUSED: "sessão da loja reaproveitada",
    LOGIN_OK: "login feito na loja",
    LOGIN_NO_CREDENTIAL: "login necessário, sem credencial",
    LOGIN_BLOCKED: "login bloqueado (captcha/2FA)",
    LOGIN_REFUSED_ORIGIN: "login recusado: origem ou destino do formulário fora da loja cadastrada",
    LOGIN_AMBIGUOUS: "login com mais de uma credencial no cofre para a loja; nenhuma usada",
    LOGIN_FAILED: "login não concluído",
}
# Depois destes, o preço pode ser lido de novo; os demais encerram a loja e a pesquisa segue.
READABLE = (LOGIN_NOT_NEEDED, SESSION_REUSED, LOGIN_OK)

# Lista de permissão: as lojas cadastradas na pesquisa (mesma lista de store_browser.read_public_offer).
LOGIN_STORES = ("infostore.com.br", "truedata.com.br", "disbralam.com.br", "tecmasternet.com",
                "tecmasternet.com.br", "lojasqueiroz.com.br", "cocil.com.br", "mercadolivre.com.br")
VAULT_COMMAND = ("/opt/hermes-vw/run",)
# Saídas do check --dominio (integrations/hermes-vw/check).
VAULT_NO_LOGIN, VAULT_AMBIGUOUS = 3, 4


def store_domain(url, allowed):
    """Domínio cadastrado que corresponde à URL https (host exato ou subdomínio, porta padrão)."""
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError:
        return None
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or parsed.username or parsed.password or port not in (None, 443) or not host:
        return None
    return next((d for d in allowed if host == d or host.endswith("." + d)), None)


def same_origin(url, host):
    """True só para a origem exata https://<host> (porta padrão, sem usuário/senha na URL)."""
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError:
        return False
    return (parsed.scheme == "https" and not parsed.username and not parsed.password and port in (None, 443)
            and bool(host) and (parsed.hostname or "").lower().rstrip(".") == host)


# Sinais da página, sem devolver texto da página nem valor de campo. Marca os campos de login com
# data-ceea-login para o preenchedor; MARK=false só observa.
SIGNALS = r"""(MARK) => {
  const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const skip = 'header,nav,footer,aside,[class*=cart i],[id*=cart i],[class*=carrinho i],[id*=carrinho i]';
  let price = false;
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const m = node.nodeValue.match(/R\$\s*(\d[\d.]*(?:,\d{2})?)/);
    if (!m || /^0+(?:,0+)?$/.test(m[1].replace(/\./g, ''))) continue;
    const el = node.parentElement;
    if (el && !el.closest(skip) && visible(el)) { price = true; break; }
  }
  const text = (document.body && document.body.innerText || '').slice(0, 20000);
  const passwords = [...document.querySelectorAll('input[type=password]')].filter(visible);
  const pw = passwords[0] || null;
  const form = pw ? pw.form : null;
  let user = null;
  if (pw) {
    const scope = form || pw.closest('div,section,main,body');
    const fields = [...scope.querySelectorAll('input')].filter(i => visible(i) &&
      /^(text|email|tel|)$/i.test(i.getAttribute('type') || '') && !i.disabled && !i.readOnly);
    user = fields.find(i => /user|email|login|cpf|cnpj|usuario/i.test([i.name, i.id, i.autocomplete].join(' '))) ||
           fields.filter(i => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null;
  }
  const captcha = !!document.querySelector(
    'iframe[src*="recaptcha" i],iframe[src*="hcaptcha" i],iframe[src*="challenges.cloudflare.com" i],' +
    '.g-recaptcha,.h-captcha,.cf-turnstile,[name="cf-turnstile-response"],[name="g-recaptcha-response"],' +
    '[name="h-captcha-response"],#challenge-form,#captcha,input[name*="captcha" i]') ||
    /não sou um robô|nao sou um robo|i'?m not a robot|verifique que você é humano|verify you are human/i.test(text);
  const otp = [...document.querySelectorAll('input')].some(i => visible(i) && (
      i.autocomplete === 'one-time-code' || /(^|[^a-z])(otp|2fa|mfa|totp|token|codigo|verification.?code)([^a-z]|$)/i.test(i.name + ' ' + i.id))) ||
    /código de verificação|codigo de verificacao|autenticação em (duas|dois) (etapas|fatores)|verificação em duas etapas|two-factor/i.test(text);
  const loginText = /(fa[çc]a|efetue|realize)\s+(o\s+|seu\s+)?login|entre\s+(na\s+sua\s+conta\s+)?para\s+(ver|visualizar)|login\s+para\s+(ver|visualizar)|pre[çc]o[s]?\s+(dispon[ií]ve(l|is)\s+)?(somente|apenas)?\s*(para|ap[óo]s)\s+(clientes|login|cadastr)|identifique-se/i.test(text);
  const loginPath = /(^|\/)(login|entrar|signin|sign-in|minha-?conta|minhaconta|account|my-account|conta)(\/|$|\.)/i.test(location.pathname);
  const controls = [...document.querySelectorAll('a,button')].filter(visible);
  const loggedIn = !pw && (controls.some(el => /^\s*(sair|logout|desconectar|encerrar sess[ãa]o)\s*$/i.test(el.innerText)) ||
    /ol[áa],\s*\S+/i.test(text));
  const link = controls.find(el => el.tagName === 'A' && el.href &&
    (/^\s*(entrar|login|fazer login|fa[çc]a login|acessar conta|j[áa] sou cliente)\s*$/i.test(el.innerText) ||
     /(^|\/)(login|entrar|signin|minha-?conta|minhaconta|account)(\/|$|\?)/i.test(new URL(el.href, location.href).pathname)));
  if (MARK) {
    document.querySelectorAll('[data-ceea-login]').forEach(el => el.removeAttribute('data-ceea-login'));
    if (pw && user) { pw.setAttribute('data-ceea-login', 'password'); user.setAttribute('data-ceea-login', 'username'); }
  }
  const submit = form && [...form.querySelectorAll('button,input[type=submit]')].find(b => visible(b) &&
    (b.type || '').toLowerCase() === 'submit');
  return {href: location.href, ready: document.readyState, price, password: !!pw, user: !!user, form: !!form,
    action: form ? form.action : null, method: form ? (form.method || 'get').toLowerCase() : null,
    submitAction: submit && submit.formAction ? submit.formAction : null,
    captcha, otp, loginText, loginPath, loggedIn, loginLink: link ? link.href : null};
}"""

# Rechecagem feita pelo preenchedor imediatamente antes de digitar (sem segredo no código).
TARGET = r"""function(ROLE) {
  const el = document.querySelector('[data-ceea-login="' + ROLE + '"]');
  if (!el || el.type === 'hidden' || !el.form) return null;
  const submit = [...el.form.querySelectorAll('button,input[type=submit]')].find(b => (b.type || '').toLowerCase() === 'submit');
  return JSON.stringify({href: location.href, action: el.form.action,
    submitAction: submit && submit.formAction ? submit.formAction : null});
}"""


class _Socket:
    """Cliente WebSocket mínimo (RFC 6455) para o CDP local. Não registra quadros."""

    def __init__(self, url, timeout=30):
        parsed = urlsplit(url)
        if parsed.scheme != "ws" or parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
            raise ValueError("O CDP precisa ser local (ws://127.0.0.1).")
        self.sock = socket.create_connection((parsed.hostname, parsed.port or 80), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET {parsed.path or '/'} HTTP/1.1\r\nHost: {parsed.netloc}\r\nUpgrade: websocket\r\n"
                           f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(1)
            if not chunk:
                raise ConnectionError("CDP recusou a conexão.")
            head += chunk
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise ConnectionError("CDP recusou a conexão.")

    def _exact(self, size):
        data = b""
        while len(data) < size:
            chunk = self.sock.recv(size - len(data))
            if not chunk:
                raise ConnectionError("Conexão CDP encerrada.")
            data += chunk
        return data

    def send(self, text):
        data = text.encode()
        head = bytes([0x81])
        size = len(data)
        head += bytes([0x80 | size]) if size < 126 else bytes([0x80 | 126]) + struct.pack("!H", size) if size < 65536 \
            else bytes([0x80 | 127]) + struct.pack("!Q", size)
        mask = os.urandom(4)
        self.sock.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        message = b""
        while True:
            first, second = self._exact(2)
            size = second & 0x7F
            if size == 126:
                size = struct.unpack("!H", self._exact(2))[0]
            elif size == 127:
                size = struct.unpack("!Q", self._exact(8))[0]
            payload = self._exact(size)
            opcode = first & 0x0F
            if opcode == 8:
                raise ConnectionError("Conexão CDP encerrada.")
            if opcode == 9:
                continue
            message += payload
            if first & 0x80:
                return message.decode("utf-8", "replace")

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


class Cdp:
    """Uma conexão CDP com respostas por id; eventos são descartados."""

    def __init__(self, ws_url, timeout=30):
        self.ws, self.next_id = _Socket(ws_url, timeout), 0

    def call(self, method, params=None):
        self.next_id += 1
        self.ws.send(json.dumps({"id": self.next_id, "method": method, "params": params or {}}))
        while True:
            reply = json.loads(self.ws.recv())
            if reply.get("id") == self.next_id:
                if "error" in reply:
                    # Só o código do erro: a mensagem do CDP pode ecoar parâmetros.
                    raise RuntimeError("CDP " + method + " falhou (" + str(reply["error"].get("code")) + ")")
                return reply.get("result", {})

    def evaluate(self, expression):
        result = self.call("Runtime.evaluate", {"expression": expression, "returnByValue": True})
        if "exceptionDetails" in result:
            raise RuntimeError("Script da página falhou.")
        return result.get("result", {}).get("value")

    def close(self):
        self.ws.close()


def _http_json(endpoint, path):
    parsed = urlsplit(endpoint)
    if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("O CDP precisa ser local (http://127.0.0.1:<porta>).")
    with urlopen(Request(endpoint.rstrip("/") + path), timeout=10) as response:
        return json.loads(response.read())


def _same_store(url, domain):
    return store_domain(url, (domain,)) == domain


class VaultCredentials:
    """Pede ao cofre o login da loja; o valor vai do cofre direto ao preenchedor pela entrada padrão."""

    def __init__(self, command=VAULT_COMMAND, env=None, timeout=120):
        self.command, self.env, self.timeout = tuple(command), env, timeout

    def fill(self, host, filler):
        try:
            done = subprocess.run([*self.command, "--dominio", host, "--campo", "login", "--", *filler],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  env=self.env, timeout=self.timeout)
        except (OSError, subprocess.TimeoutExpired):
            return "failed"
        return {0: "ok", VAULT_NO_LOGIN: "no_credential", VAULT_AMBIGUOUS: "ambiguous"}.get(done.returncode, "failed")


class StoreLogin:
    """Login sob demanda numa aba própria do navegador da pesquisa."""

    def __init__(self, cdp_http, credentials, allowed=LOGIN_STORES, timeout=20, python=sys.executable):
        self.cdp_http, self.credentials, self.allowed = cdp_http, credentials, tuple(allowed)
        self.timeout, self.python = timeout, python

    def __call__(self, url):
        domain = store_domain(url, self.allowed)
        if not domain:
            return LOGIN_REFUSED_ORIGIN
        browser = Cdp(_http_json(self.cdp_http, "/json/version")["webSocketDebuggerUrl"])
        target = None
        try:
            target = browser.call("Target.createTarget", {"url": "about:blank", "background": True})["targetId"]
            port = urlsplit(self.cdp_http).port
            ws_url = f"ws://127.0.0.1:{port}/devtools/page/{target}"
            page = Cdp(ws_url)
            try:
                return self._run(page, ws_url, url, domain)
            finally:
                page.close()
        except (OSError, RuntimeError, ValueError, KeyError, TimeoutError):
            return LOGIN_FAILED
        finally:
            if target:
                try:
                    browser.call("Target.closeTarget", {"targetId": target})
                except (OSError, RuntimeError):
                    pass
            browser.close()

    def _wait(self, page, previous=None):
        deadline = time.monotonic() + self.timeout
        while time.monotonic() < deadline:
            try:
                state = page.evaluate("[document.readyState, !!window.__ceeaOld]")
                if state and state[0] == "complete" and not (previous and state[1]):
                    return True
            except (RuntimeError, ConnectionError):
                pass
            time.sleep(0.15)
        return False

    def _go(self, page, url):
        page.call("Page.navigate", {"url": url})
        time.sleep(0.2)
        self._wait(page)

    def _signals(self, page, mark=False):
        return page.evaluate("(" + SIGNALS + ")(" + ("true" if mark else "false") + ")")

    def _run(self, page, ws_url, url, domain):
        self._go(page, url)
        state = self._signals(page)
        if not _same_store(state["href"], domain):
            return LOGIN_REFUSED_ORIGIN
        if state["price"]:
            return SESSION_REUSED if state["loggedIn"] else LOGIN_NOT_NEEDED
        if not (state["password"] or state["loginText"] or state["loginPath"]):
            return SESSION_REUSED if state["loggedIn"] else LOGIN_NOT_NEEDED
        if state["captcha"] or state["otp"]:
            return LOGIN_BLOCKED
        if not state["password"]:
            link = state.get("loginLink")
            if not link:
                return LOGIN_FAILED
            if not _same_store(link, domain):
                return LOGIN_REFUSED_ORIGIN
            self._go(page, link)
            state = self._signals(page)
            if not _same_store(state["href"], domain):
                return LOGIN_REFUSED_ORIGIN
            if state["captcha"] or state["otp"]:
                return LOGIN_BLOCKED
        state = self._signals(page, mark=True)
        if not (state["password"] and state["user"] and state["form"]):
            return LOGIN_FAILED
        # Origem exata da página de login: o formulário e o botão precisam enviar para ela mesma, e o
        # cofre só entrega o login cuja URI tem essa origem.
        if not _same_store(state["href"], domain):
            return LOGIN_REFUSED_ORIGIN
        host = (urlsplit(state["href"]).hostname or "").lower().rstrip(".")
        for target in (state["href"], state["action"], state["submitAction"] or state["action"]):
            if not target or not same_origin(target, host):
                return LOGIN_REFUSED_ORIGIN
        if state["method"] != "post":
            # GET colocaria a senha na URL (histórico, logs do servidor).
            return LOGIN_REFUSED_ORIGIN
        filler = [self.python, "-I", str(Path(__file__).resolve()), "--preencher", "--ws", ws_url,
                  "--dominio", host]
        outcome = self.credentials.fill(host, filler)
        if outcome != "ok":
            self._clear(page)
            return {"no_credential": LOGIN_NO_CREDENTIAL, "ambiguous": LOGIN_AMBIGUOUS}.get(outcome, LOGIN_FAILED)
        after = self._signals(page)
        if not (same_origin(after["href"], host) and after["action"] and same_origin(after["action"], host)
                and (not after["submitAction"] or same_origin(after["submitAction"], host))):
            self._clear(page)
            return LOGIN_REFUSED_ORIGIN
        page.evaluate("window.__ceeaOld = true")
        submitted = page.evaluate("""(() => { const pw = document.querySelector('[data-ceea-login="password"]');
          if (!pw || !pw.form) return false; pw.form.requestSubmit(); return true; })()""")
        if not submitted:
            self._clear(page)
            return LOGIN_FAILED
        self._wait(page, previous=True)
        state = self._signals(page)
        if not _same_store(state["href"], domain):
            return LOGIN_REFUSED_ORIGIN
        if state["captcha"] or state["otp"]:
            return LOGIN_BLOCKED
        if state["password"] and not state["loggedIn"]:
            self._clear(page)
            return LOGIN_FAILED
        self._go(page, url)
        state = self._signals(page)
        if not _same_store(state["href"], domain):
            return LOGIN_REFUSED_ORIGIN
        return LOGIN_OK if state["price"] or state["loggedIn"] or not state["password"] else LOGIN_FAILED

    @staticmethod
    def _clear(page):
        try:
            page.evaluate("document.querySelectorAll('[data-ceea-login]').forEach(el => { el.value = ''; })")
        except (RuntimeError, ConnectionError):
            pass


def _fill(ws_url, host, secret):
    """Processo preenchedor: recebe 'usuário\\0senha' pela entrada padrão e digita via Input.insertText."""
    user, sep, password = secret.partition("\0")
    if not sep or not user or not password:
        return 1
    page = Cdp(ws_url)
    try:
        # Aba em segundo plano: emula foco para o campo receber o texto.
        page.call("Emulation.setFocusEmulationEnabled", {"enabled": True})
        for role, value in (("username", user), ("password", password)):
            found = page.call("Runtime.evaluate", {"expression": "document.documentElement", "returnByValue": False})
            info = page.call("Runtime.callFunctionOn", {
                "functionDeclaration": TARGET, "objectId": found["result"]["objectId"],
                "arguments": [{"value": role}], "returnByValue": True})
            data = json.loads(info.get("result", {}).get("value") or "null")
            if not data or not all(same_origin(u, host) for u in
                                   (data["href"], data["action"], data["submitAction"] or data["action"])):
                return 1
            page.evaluate(f"""(() => {{ const el = document.querySelector('[data-ceea-login="{role}"]');
              el.focus(); el.value = ''; return document.activeElement === el; }})()""")
            page.call("Input.insertText", {"text": value})
        return 0
    finally:
        page.close()


def make_login(cdp_http="http://127.0.0.1:9322", credentials=None, allowed=LOGIN_STORES):
    return StoreLogin(cdp_http, credentials or VaultCredentials(), allowed)


if __name__ == "__main__":
    # Só o modo preenchedor tem entrada de linha de comando; nenhum argumento é segredo.
    args = sys.argv[1:]
    try:
        if len(args) != 5 or args[0] != "--preencher" or args[1] != "--ws" or args[3] != "--dominio" \
                or not re.fullmatch(r"[a-z0-9.-]+", args[4]):
            raise SystemExit(2)
        raise SystemExit(_fill(args[2], args[4], sys.stdin.read(4096)))
    except SystemExit:
        raise
    except Exception:
        # Sem mensagem: uma exceção poderia carregar o valor recebido.
        raise SystemExit(1)
