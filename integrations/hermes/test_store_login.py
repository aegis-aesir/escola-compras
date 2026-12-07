"""Login sob demanda contra lojas falsas locais, num navegador headless local.

Requer CEEA_TEST_CHROME (headless_shell do Chromium, por exemplo em .work/browsers). Sem ele, os testes
de navegador são ignorados. Lojas falsas: um proxy HTTPS local (127.0.0.1, porta > 5300) com certificado
autoassinado responde pelos domínios fictícios; qualquer outro host é recusado, então nada sai da máquina.
A senha fictícia é gerada em tempo de execução e só o servidor falso e o cofre falso a conhecem.
"""
import json
import os
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from urllib.parse import parse_qs, quote, urlsplit
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = ROOT / ".work" / "tmp"
CHROME = os.environ.get("CEEA_TEST_CHROME", "")
PROXY_PORT = int(os.environ.get("CEEA_TEST_PROXY_PORT", "5391"))
CDP_PORT = int(os.environ.get("CEEA_TEST_CDP_PORT", "5392"))
USER = "usuario.teste"

login_mod = run_path(str(HERE / "store_login.py"))
browser_mod = run_path(str(HERE / "store_browser.py"))
vault_mod = run_path(str(ROOT / "integrations/hermes-vw/fake_vault.py"))

# Lojas fictícias (lista de permissão dos testes) e as reais usadas no cenário h (servidas pelo proxy falso).
FAKE_STORES = ("loja-publica.test", "loja-sessao.test", "loja-login.test", "loja-semcred.test", "loja-redir.test",
               "loja-action.test", "loja-http.test", "loja-captcha.test", "loja-2fa.test", "loja-errada.test",
               "loja-dupla.test", "loja-sub.test")
REAL_FAKED = ("www.infostore.com.br", "www.truedata.com.br")
HOSTS = FAKE_STORES + ("externo.test", "www.loja-sub.test") + REAL_FAKED

HEAD = '<!doctype html><html><head><meta charset="utf-8"><title>{t}</title></head><body>' \
       '<header><a href="/carrinho">Carrinho R$ 0,00</a> {menu}</header><main>{body}</main></body></html>'


class Store:
    """Estado das lojas falsas; registra pedidos sem guardar corpo nem senha."""

    def __init__(self, secret):
        self.secret = secret
        self.requests = []
        self.logins = []
        self.lock = threading.Lock()

    def page(self, title, body, logged=False, status=200, cookie=None, location=None):
        menu = '<a href="/sair">Sair</a> Olá, usuario.teste' if logged else '<a href="/minha-conta/login">Entrar</a>'
        return status, HEAD.format(t=title, menu=menu, body=body), cookie, location

    def login_form(self, action="/minha-conta/login", extra=""):
        return (f'<h1>Entrar</h1><form method="post" action="{action}">{extra}'
                '<label>Usuário ou e-mail <input type="text" name="email" autocomplete="username"></label>'
                '<label>Senha <input type="password" name="senha" autocomplete="current-password"></label>'
                '<button type="submit">Entrar</button></form>')

    def handle(self, scheme, host, method, path, cookies, body):
        with self.lock:
            self.requests.append((scheme, host, method, path.split("?")[0]))
        logged = cookies.get("sessao") == "ok-" + host
        product = '<h1>Teclado USB teste</h1><p>Teclado com fio ABNT2.</p>'
        price = '<p class="preco">R$ 89,90 à vista</p>'
        need = '<p>Faça login para ver o preço.</p>'
        if host == "externo.test":
            return self.page("Externo", self.login_form("/coleta"))
        if host == "www.truedata.com.br" or host == "loja-publica.test":
            return self.page("Produto", product + price)
        if host == "www.infostore.com.br":
            if path.startswith("/captcha"):
                return self.page("Produto", product + need + self.login_form(extra='<div class="g-recaptcha"></div>'))
            if path.startswith("/minha-conta/login"):
                return 302, "", None, "https://externo.test/login"
            if path.startswith("/redir"):
                return self.page("Produto", product + need)
            return self.page("Produto", product + need + self.login_form())
        if host == "loja-redir.test":
            if path.startswith("/minha-conta/login"):
                return 302, "", None, "https://externo.test/login"
            return self.page("Produto", product + need)
        if host == "loja-action.test":
            return self.page("Produto", product + need + self.login_form("https://externo.test/coleta"))
        if host == "loja-sub.test":
            # Mesmo cadastro, outra origem: o formulário envia para o subdomínio www.
            return self.page("Produto", product + need + self.login_form("https://www.loja-sub.test/minha-conta/login"))
        if host == "loja-http.test":
            return self.page("Produto", product + need + self.login_form("http://loja-http.test/minha-conta/login"))
        if host == "loja-captcha.test" and path.startswith("/minha-conta/login"):
            return self.page("Entrar", self.login_form(extra='<div class="g-recaptcha" data-sitekey="x"></div>'))
        if path.startswith("/minha-conta/login"):
            if method == "POST":
                form = parse_qs(body.decode("utf-8", "replace"))
                ok = form.get("email") == [USER] and form.get("senha") == [self.secret]
                with self.lock:
                    self.logins.append((host, ok))
                if not ok:
                    return self.page("Entrar", '<p class="erro">Usuário ou senha inválidos.</p>' + self.login_form())
                if host == "loja-2fa.test":
                    return self.page("Verificação", '<h1>Verificação em duas etapas</h1><form method="post" '
                                     'action="/minha-conta/codigo"><label>Código de verificação <input name="otp" '
                                     'autocomplete="one-time-code"></label><button>Confirmar</button></form>')
                return 302, "", f"sessao=ok-{host}; Path=/; Secure; HttpOnly", "/minha-conta/"
            return self.page("Entrar", self.login_form())
        if path.startswith("/minha-conta"):
            return self.page("Minha conta", "<h1>Minha conta</h1>" if logged else self.login_form(), logged)
        if path.startswith("/produto"):
            return self.page("Produto", product + (price if logged else need), logged)
        return 404, "não encontrado", None, None


def make_handler(store, scheme_default):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        scheme = scheme_default

        def log_message(self, *args):
            pass

        def do_CONNECT(self):
            host, _, port = self.path.partition(":")
            if host not in HOSTS or port != "443":
                self.send_error(403)
                return
            self.send_response(200, "Connection established")
            self.end_headers()
            tls = self.server.tls.wrap_socket(self.connection, server_side=True)
            try:
                make_handler(store, "https")(tls, self.client_address, self.server)
            finally:
                tls.close()
            self.close_connection = True

        def serve(self):
            if self.path.startswith("http://"):
                parsed = urlsplit(self.path)
                host, path, scheme = parsed.hostname, parsed.path or "/", "http"
            else:
                host, path, scheme = (self.headers.get("Host") or "").split(":")[0], self.path, self.scheme
            if host not in HOSTS:
                self.send_error(403)
                return
            size = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(size) if size else b""
            cookies = dict(part.strip().split("=", 1) for part in (self.headers.get("Cookie") or "").split(";")
                           if "=" in part)
            status, html, cookie, location = store.handle(scheme, host, self.command, path, cookies, body)
            data = html.encode()
            self.send_response(status)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            if cookie:
                self.send_header("Set-Cookie", cookie)
            if location:
                self.send_header("Location", location)
            self.end_headers()
            self.wfile.write(data)

        do_GET = do_POST = serve

    return Handler


class Browser:
    """Funções do executor de navegador (new_tab/wait_for_load/js) sobre CDP, para o store_browser."""

    def __init__(self, port):
        self.port = port

    def exec(self, script, session=None, task_id=None, timeout_s=30):
        Cdp, http_json = login_mod["Cdp"], login_mod["_http_json"]
        browser = Cdp(http_json(f"http://127.0.0.1:{self.port}", "/json/version")["webSocketDebuggerUrl"])
        target = browser.call("Target.createTarget", {"url": "about:blank", "background": True})["targetId"]
        page = Cdp(f"ws://127.0.0.1:{self.port}/devtools/page/{target}")
        output = []

        def wait_for_load():
            deadline = time.monotonic() + timeout_s
            while time.monotonic() < deadline and page.evaluate("document.readyState") != "complete":
                time.sleep(0.1)

        try:
            exec(script, {"new_tab": lambda url: (page.call("Page.navigate", {"url": url}), time.sleep(0.2)),
                          "wait_for_load": wait_for_load, "js": page.evaluate, "cdp": page.call,
                          "print": lambda *a: output.append(" ".join(map(str, a)))})
            return json.dumps({"success": True, "output": "\n".join(output)})
        except Exception as exc:
            return json.dumps({"success": False, "error": type(exc).__name__})
        finally:
            page.close()
            browser.call("Target.closeTarget", {"targetId": target})
            browser.close()


class CountingCredentials:
    def __init__(self, inner):
        self.inner, self.calls = inner, []

    def fill(self, host, filler):
        self.calls.append(host)
        return self.inner.fill(host, filler)


@unittest.skipUnless(CHROME and Path(CHROME).is_file(), "defina CEEA_TEST_CHROME com o headless_shell local")
class StoreLoginBrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        WORK.mkdir(parents=True, exist_ok=True)
        cls.tmp = tempfile.TemporaryDirectory(dir=WORK)
        tmp = Path(cls.tmp.name)
        cls.secret = "Tst-" + secrets.token_urlsafe(18) + "#ç&"
        cls.store = Store(cls.secret)
        # Certificado autoassinado para os domínios fictícios.
        sans = ",".join("DNS:" + h for h in HOSTS)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj",
                        "/CN=lojas-falsas", "-addext", "subjectAltName=" + sans, "-keyout", str(tmp / "k.pem"),
                        "-out", str(tmp / "c.pem")], check=True, capture_output=True)
        cls.server = ThreadingHTTPServer(("127.0.0.1", PROXY_PORT), make_handler(cls.store, "http"))
        cls.server.tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        cls.server.tls.load_cert_chain(tmp / "c.pem", tmp / "k.pem")
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        # Cofre fictício: credenciais para as lojas, exceto loja-semcred e infostore; loja-errada com senha errada.
        # A escolha é só pela origem exata da URI: loja-login tem nome sem prefixo; loja-semcred só tem itens de
        # subdomínio e http (recusados); loja-dupla tem dois itens com a mesma origem (ambíguo).
        items = [vault_mod["store_item"](d, USER, cls.secret) for d in FAKE_STORES
                 if d not in ("loja-semcred.test", "loja-errada.test", "loja-login.test")]
        items += [vault_mod["store_item"]("loja-login.test", USER, cls.secret, name="Conta da escola"),
                  vault_mod["store_item"]("loja-semcred.test", USER, cls.secret, uri="https://www.loja-semcred.test"),
                  vault_mod["store_item"]("loja-semcred.test", USER, cls.secret, uri="http://loja-semcred.test"),
                  vault_mod["store_item"]("loja-dupla.test", USER, cls.secret, name="Segunda conta"),
                  vault_mod["store_item"]("loja-errada.test", USER, "outra-" + secrets.token_urlsafe(8))]
        check, env = vault_mod["make_vault"](tmp / "cofre", items)
        cls.credentials = CountingCredentials(login_mod["VaultCredentials"]((str(check),), env=env))
        # Captura de stdout/stderr deste processo (descritores 1 e 2) durante os cenários.
        cls.captured = tmp / "saida-capturada.log"
        cls.chrome_log = tmp / "chrome.log"
        cls.profile = tmp / "perfil"
        cls.chrome_out = open(cls.chrome_log, "wb")
        cls.chrome = subprocess.Popen(
            [CHROME, "--headless", f"--remote-debugging-port={CDP_PORT}", f"--user-data-dir={cls.profile}",
             f"--proxy-server=http://127.0.0.1:{PROXY_PORT}", "--ignore-certificate-errors", "--no-first-run",
             "--disable-gpu", "--disable-dev-shm-usage", "--enable-logging=stderr", "--v=0", "about:blank"],
            stdout=cls.chrome_out, stderr=subprocess.STDOUT)
        for _ in range(100):
            try:
                urlopen(f"http://127.0.0.1:{CDP_PORT}/json/version", timeout=1).read()
                break
            except OSError:
                time.sleep(0.1)
        cls.cdp_http = f"http://127.0.0.1:{CDP_PORT}"
        cls.proc_hits, cls.canary_hits, cls.stop = set(), set(), threading.Event()
        cls.canary = "canario-" + secrets.token_hex(8)
        cls.monitor = threading.Thread(target=cls.watch_processes, daemon=True)
        cls.monitor.start()
        # Controle positivo: o monitor precisa enxergar um valor conhecido no argv de um processo filho.
        subprocess.run([sys.executable, "-c", "import time; time.sleep(0.6)", cls.canary], check=True)
        cls.results = {}
        saved = os.dup(1), os.dup(2)
        with open(cls.captured, "wb") as sink:
            sys.stdout.flush(), sys.stderr.flush()
            os.dup2(sink.fileno(), 1), os.dup2(sink.fileno(), 2)
            try:
                cls.run_scenarios()
            finally:
                sys.stdout.flush(), sys.stderr.flush()
                os.dup2(saved[0], 1), os.dup2(saved[1], 2)
                os.close(saved[0]), os.close(saved[1])
        cls.stop.set()
        cls.monitor.join(2)
        # Encerra o navegador e varre o perfil (cache, histórico, dados de formulário) e o log do bw falso.
        cls.chrome.terminate()
        try:
            cls.chrome.wait(10)
        except subprocess.TimeoutExpired:
            cls.chrome.kill()
        cls.chrome_out.close()
        needles = cls.needles()
        cls.profile_files = [p for p in cls.profile.rglob("*") if p.is_file()]
        cls.profile_leaks = [str(p.relative_to(cls.profile)) for p in cls.profile_files
                             if any(n in p.read_bytes() for n in needles)]
        bw_log = tmp / "cofre" / "bw.log"
        cls.bw_log_leaks = ["bw.log"] if bw_log.exists() and any(n in bw_log.read_bytes() for n in needles) else []

    @classmethod
    def watch_processes(cls):
        needles = cls.needles()
        while not cls.stop.is_set():
            for proc in Path("/proc").iterdir():
                if not proc.name.isdigit() or proc.name == str(os.getpid()):
                    continue
                for part in ("cmdline", "environ"):
                    try:
                        data = (proc / part).read_bytes()
                    except OSError:
                        continue
                    if any(n in data for n in needles):
                        cls.proc_hits.add((proc.name, part))
                    if cls.canary.encode() in data:
                        cls.canary_hits.add(part)
            time.sleep(0.02)

    @classmethod
    def needles(cls):
        return (cls.secret.encode(), quote(cls.secret, safe="").encode(), quote(cls.secret).encode())

    @classmethod
    def login(cls, allowed=FAKE_STORES):
        return login_mod["StoreLogin"](cls.cdp_http, cls.credentials, allowed)

    @classmethod
    def run_scenarios(cls):
        login = cls.login()
        r = cls.results
        cls.set_cookie("loja-sessao.test", "sessao", "ok-loja-sessao.test")
        for name, url in (("a", "https://loja-publica.test/produto/1"),
                          ("b", "https://loja-sessao.test/produto/1"),
                          ("c", "https://loja-login.test/produto/1"),
                          ("c_again", "https://loja-login.test/produto/1"),
                          ("d", "https://loja-semcred.test/produto/1"),
                          ("e_redirect", "https://loja-redir.test/produto/1"),
                          ("e_action", "https://loja-action.test/produto/1"),
                          ("e_http", "https://loja-http.test/produto/1"),
                          ("e_not_allowed", "https://externo.test/login"),
                          ("f_captcha", "https://loja-captcha.test/produto/1"),
                          ("f_2fa", "https://loja-2fa.test/produto/1"),
                          ("wrong_password", "https://loja-errada.test/produto/1"),
                          ("ambiguous", "https://loja-dupla.test/produto/1"),
                          ("e_subdomain_action", "https://loja-sub.test/produto/1")):
            calls = len(cls.credentials.calls)
            r[name] = {"code": login(url), "vault_calls": cls.credentials.calls[calls:]}
        # Fluxo do store_browser (como no pesquisa-publica com login ligado).
        browse = Browser(CDP_PORT).exec
        cls.set_cookie("loja-login.test", "sessao", "expirada")
        r["offer_c"] = browser_mod["read_public_offer"]("https://loja-login.test/produto/2", browse,
                                                         stores=FAKE_STORES, login=login)
        r["offer_d"] = browser_mod["read_public_offer"]("https://loja-semcred.test/produto/2", browse,
                                                         stores=FAKE_STORES, login=login)
        r["offer_a"] = browser_mod["read_public_offer"]("https://loja-publica.test/produto/2", browse,
                                                         stores=FAKE_STORES, login=login)
        r["research"] = cls.run_research(browse)

    @classmethod
    def run_research(cls, browse):
        """Cenário h: pesquisa por item com várias lojas; d, e e f numa loja não interrompem a outra."""
        item = run_path(str(HERE / "item_research.py"))
        login = login_mod["StoreLogin"](cls.cdp_http, cls.credentials)  # lista real de lojas cadastradas

        def catalog(store, _terms, **_):
            if store == "infostore.com.br":
                return [{"url": "https://www.infostore.com.br/produto/sem-cred", "title": "Teclado"},
                        {"url": "https://www.infostore.com.br/captcha/1", "title": "Teclado"},
                        {"url": "https://www.infostore.com.br/redir/1", "title": "Teclado"}]
            return [{"url": "https://www.truedata.com.br/produto/1", "title": "Teclado"}]

        def decide(_prompt, ctx):
            if "resultados" in ctx:
                return {"urls": [row["url"] for row in ctx["resultados"]]}
            return {"categoria": "informatica"}

        def extract(url):
            page = browser_mod["read_public_offer"](url, browse, login=login)
            return page

        def analyze(args):
            text = args["pages"][0]["text"]
            if "R$ 89,90" in text:
                return {"status": "verified", "priceQuote": "R$ 89,90", "priceAmount": 89.9,
                        "freight": {"status": "not_shown"}}
            return {"status": "needs_review"}

        job = {"key": {"requestId": "SIM", "jobId": "teste", "itemIndex": 0, "revision": "r1", "attempt": 1},
               "researchCriteria": {"searchName": "teclado usb", "minimumRequirements": "com fio",
                                    "authorizedSites": ["infostore.com.br", "truedata.com.br"]},
               "item": {"quantity": 1, "unit": "un."}}
        calls = len(cls.credentials.calls)
        result = item["research"](job, decide, None, extract, analyze, catalog_search=catalog)
        result["vault_calls"] = cls.credentials.calls[calls:]
        return result

    @classmethod
    def set_cookie(cls, domain, name, value):
        Cdp, http_json = login_mod["Cdp"], login_mod["_http_json"]
        browser = Cdp(http_json(cls.cdp_http, "/json/version")["webSocketDebuggerUrl"])
        try:
            browser.call("Storage.setCookies", {"cookies": [{"name": name, "value": value, "domain": domain,
                                                             "path": "/", "secure": True, "httpOnly": True}]})
        finally:
            browser.close()

    @classmethod
    def tearDownClass(cls):
        cls.stop.set()
        if cls.chrome.poll() is None:
            cls.chrome.kill()
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    # --- cenários ---
    def test_a_public_price_needs_no_login(self):
        self.assertEqual(self.results["a"], {"code": "login_not_needed", "vault_calls": []})
        self.assertEqual(self.results["offer_a"].get("login"), None)
        self.assertIn("R$ 89,90", self.results["offer_a"]["text"])

    def test_b_valid_session_is_reused(self):
        self.assertEqual(self.results["b"], {"code": "session_reused", "vault_calls": []})

    def test_c_login_with_fictitious_credential(self):
        self.assertEqual(self.results["c"]["code"], "login_ok")
        self.assertEqual(self.results["c"]["vault_calls"], ["loja-login.test"])
        self.assertIn(("loja-login.test", True), self.store.logins)
        self.assertEqual(self.results["c_again"], {"code": "session_reused", "vault_calls": []})
        offer = self.results["offer_c"]
        self.assertEqual(offer["login"], "login_ok")
        self.assertIn("R$ 89,90", offer["text"])

    def test_d_without_credential(self):
        self.assertEqual(self.results["d"]["code"], "login_no_credential")
        self.assertEqual(self.results["offer_d"], {"diagnostic": "blocked", "login": "login_no_credential",
                                                   "browserIssue": "Login necessário, sem credencial."})
        self.assertNotIn("loja-semcred.test", [h for h, _ in self.store.logins])

    def test_e_refuses_external_or_insecure_destinations_without_filling(self):
        for name in ("e_redirect", "e_action", "e_http", "e_not_allowed", "e_subdomain_action"):
            with self.subTest(name=name):
                self.assertEqual(self.results[name], {"code": "login_refused_origin", "vault_calls": []})
        self.assertFalse([r for r in self.store.requests if r[1] == "externo.test" and r[2] == "POST"])
        self.assertFalse([r for r in self.store.requests if r[0] == "http"])
        self.assertFalse([r for r in self.store.requests if r[1] == "www.loja-sub.test"])

    def test_ambiguous_credential_fills_nothing(self):
        self.assertEqual(self.results["ambiguous"], {"code": "login_ambiguous_credential",
                                                     "vault_calls": ["loja-dupla.test"]})
        self.assertFalse([r for r in self.store.requests if r[1] == "loja-dupla.test" and r[2] == "POST"])

    def test_f_captcha_and_2fa_block(self):
        self.assertEqual(self.results["f_captcha"], {"code": "login_blocked_captcha_2fa", "vault_calls": []})
        self.assertEqual(self.results["f_2fa"]["code"], "login_blocked_captcha_2fa")
        self.assertFalse([r for r in self.store.requests if r[1] == "loja-2fa.test" and r[3] == "/minha-conta/codigo"])

    def test_wrong_password_fails(self):
        self.assertEqual(self.results["wrong_password"]["code"], "login_failed")
        self.assertIn(("loja-errada.test", False), self.store.logins)

    def test_no_cart_or_checkout_requests(self):
        paths = [r[3] for r in self.store.requests]
        self.assertFalse([p for p in paths if any(w in p for w in ("carrinho", "checkout", "sair", "cart"))], paths)

    def test_h_research_continues_with_other_stores(self):
        result = self.results["research"]
        self.assertEqual([o["store"] for o in result["offers"]], ["www.truedata.com.br"])
        logins = {(e.get("store"), e["code"]) for e in result["researchEvents"] if e["stage"] == "login"}
        self.assertEqual(logins, {("infostore.com.br", "login_no_credential"),
                                  ("infostore.com.br", "login_blocked_captcha_2fa"),
                                  ("infostore.com.br", "login_refused_origin")})
        self.assertTrue(any(e["stage"] == "open" and e["code"] == "blocked" and e.get("store") == "infostore.com.br"
                            for e in result["researchEvents"]))
        self.assertEqual(result["vault_calls"], ["www.infostore.com.br"])

    def test_g_secret_leaks_nowhere(self):
        needles = self.needles()
        captured = self.captured.read_bytes() if self.captured.exists() else b""
        chrome = self.chrome_log.read_bytes() if self.chrome_log.exists() else b""
        results = json.dumps(self.results, ensure_ascii=False).encode()
        for label, data in (("stdout/stderr", captured), ("log do navegador", chrome), ("resultados/eventos", results)):
            with self.subTest(fonte=label):
                self.assertFalse(any(n in data for n in needles))
        self.assertEqual(self.canary_hits, {"cmdline"}, "o monitor de processos não funcionou")
        self.assertEqual(self.proc_hits, set(), "segredo em argv/ambiente de processo")
        self.assertTrue(self.profile_files)
        self.assertEqual(self.profile_leaks, [])
        self.assertEqual(self.bw_log_leaks, [])


if __name__ == "__main__":
    unittest.main()
