"""Regras do login sob demanda sem navegador: lista de permissão, códigos e integração com store_browser."""
import json
import unittest
from pathlib import Path
from runpy import run_path

HERE = Path(__file__).resolve().parent
login_mod = run_path(str(HERE / "store_login.py"))
browser_mod = run_path(str(HERE / "store_browser.py"))


class StoreDomainTest(unittest.TestCase):
    def test_allowlist(self):
        domain = login_mod["store_domain"]
        stores = ("infostore.com.br", "cocil.com.br")
        self.assertEqual(domain("https://www.infostore.com.br/p", stores), "infostore.com.br")
        self.assertEqual(domain("https://cocil.com.br:443/p", stores), "cocil.com.br")
        for url in ("http://www.infostore.com.br/p", "https://infostore.com.br.evil.test/p",
                    "https://xinfostore.com.br/p", "https://u:p@infostore.com.br/", "https://infostore.com.br:8443/",
                    "https://evil.test/?https://infostore.com.br", "javascript:alert(1)", "https://[::1/"):
            with self.subTest(url=url):
                self.assertIsNone(domain(url, stores))

    def test_same_origin_is_exact(self):
        same = login_mod["same_origin"]
        for url in ("https://tecmasternet.com/conta", "https://TecMasterNet.com:443/", "https://tecmasternet.com./x"):
            with self.subTest(url=url):
                self.assertTrue(same(url, "tecmasternet.com"))
        for url in ("https://www.tecmasternet.com/", "http://tecmasternet.com/", "https://tecmasternet.com:8443/",
                    "https://u:p@tecmasternet.com/", "https://tecmasternet.com.br/", "https://com/",
                    "https://[::1/", ""):
            with self.subTest(url=url):
                self.assertFalse(same(url, "tecmasternet.com"))
        self.assertFalse(same("https://www.tecmasternet.com/", "tecmasternet.com"))
        self.assertFalse(same("https://tecmasternet.com/", ""))

    def test_outside_allowlist_is_refused_without_browser(self):
        login = login_mod["StoreLogin"]("http://127.0.0.1:9", None, ("loja.test",))
        self.assertEqual(login("https://outra.test/p"), "login_refused_origin")

    def test_cdp_must_be_local(self):
        with self.assertRaises(ValueError):
            login_mod["_http_json"]("http://10.0.0.59:9322", "/json/version")
        with self.assertRaises(ValueError):
            login_mod["_Socket"]("ws://10.0.0.59:9322/devtools/browser/x")

    def test_messages_cover_codes(self):
        codes = {v for k, v in login_mod.items() if k.isupper() and isinstance(v, str) and v.startswith(("login_", "session_"))}
        self.assertEqual(codes, set(login_mod["MESSAGES"]))
        self.assertEqual(login_mod["MESSAGES"]["login_no_credential"], "login necessário, sem credencial")
        self.assertEqual(login_mod["MESSAGES"]["login_blocked_captcha_2fa"], "login bloqueado (captcha/2FA)")


class ReadOfferWithLoginTest(unittest.TestCase):
    def browse_returning(self, *pages):
        queue = list(pages)

        def browse(script, **_):
            return json.dumps({"success": True, "output": json.dumps(queue.pop(0))})
        return browse

    def read(self, pages, code, url="https://www.infostore.com.br/p"):
        calls = []

        def login(target):
            calls.append(target)
            return code
        return browser_mod["read_public_offer"](url, self.browse_returning(*pages), login=login), calls

    def test_price_visible_skips_login(self):
        page, calls = self.read([{"title": "T", "text": "T R$ 10,00"}], "login_ok")
        self.assertEqual(calls, [])
        self.assertNotIn("login", page)

    def test_login_ok_rereads(self):
        page, calls = self.read([{"title": "T", "text": "Faça login"}, {"title": "T", "text": "T R$ 10,00"}], "login_ok")
        self.assertEqual(calls, ["https://www.infostore.com.br/p"])
        self.assertEqual(page["login"], "login_ok")
        self.assertIn("R$ 10,00", page["text"])

    def test_blocking_codes_become_diagnostics(self):
        for code, issue in (("login_no_credential", "Login necessário, sem credencial."),
                            ("login_blocked_captcha_2fa", "Login bloqueado (captcha/2FA).")):
            with self.subTest(code=code):
                page, _ = self.read([{"title": "T", "text": "Faça login"}], code)
                self.assertEqual(page, {"diagnostic": "blocked", "browserIssue": issue, "login": code})

    def test_without_login_callable_behaviour_is_unchanged(self):
        page = browser_mod["read_public_offer"]("https://www.infostore.com.br/p",
                                                self.browse_returning({"title": "T", "text": "Faça login"}))
        self.assertEqual(page, {"title": "T", "text": "Faça login"})

    def test_store_outside_list_never_calls_login(self):
        page, calls = self.read([], "login_ok", url="https://loja-desconhecida.test/p")
        self.assertEqual((page, calls), ({}, []))


if __name__ == "__main__":
    unittest.main()
