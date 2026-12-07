"""check --dominio com cofre fictício (senha gerada em tempo de execução, nunca gravada no repositório)."""
import os
import secrets
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from fake_vault import make_vault, store_item

WORK = Path(__file__).resolve().parents[2] / ".work" / "tmp"


class CheckDominioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        WORK.mkdir(parents=True, exist_ok=True)
        cls.tmp = tempfile.TemporaryDirectory(dir=WORK)
        cls.secret = "Tst-" + secrets.token_urlsafe(16)
        cls.items = [
            # O nome não importa: só a origem exata https://<host> da URI.
            store_item("loja-a.test", "usuario.teste", cls.secret, name="loja-a.test"),
            store_item("loja-b.test", "usuario.teste", cls.secret, uri="https://www.loja-b.test/conta"),
            store_item("porta.test", "u", cls.secret, uri="https://porta.test:443/entrar"),
            store_item("dupla.test", "u1", cls.secret),
            store_item("dupla.test", "u2", cls.secret, name="Outro nome", uri="https://dupla.test/login"),
            store_item("inseguro.test", "u", cls.secret, uri="http://inseguro.test"),
            store_item("outraporta.test", "u", cls.secret, uri="https://outraporta.test:8443"),
            store_item("semesquema.test", "u", cls.secret, uri="semesquema.test"),
            store_item("pessoal.test", "u", cls.secret, organization=None),
            store_item("nota.test", "u", cls.secret, item_type=2),
        ]
        cls.check, cls.env = make_vault(cls.tmp.name, cls.items)
        cls.sink = Path(cls.tmp.name) / "recebido"

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_check(self, *args):
        consumer = [sys.executable, "-I", "-c",
                    "import sys,pathlib; pathlib.Path(sys.argv[1]).write_bytes(sys.stdin.buffer.read())", str(self.sink)]
        if self.sink.exists():
            self.sink.unlink()
        return subprocess.run([str(self.check), *args, "--", *consumer] if "--campo" in args else [str(self.check), *args],
                              env=self.env, capture_output=True, timeout=60)

    def assert_no_secret(self, done):
        self.assertNotIn(self.secret.encode(), done.stdout + done.stderr)

    def test_exact_origin_delivers_user_and_password_by_stdin(self):
        done = self.run_check("--dominio", "loja-a.test", "--campo", "login")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.sink.read_bytes(), b"usuario.teste\0" + self.secret.encode())
        self.assert_no_secret(done)

    def test_name_without_prefix_path_and_default_port(self):
        for host in ("loja-a.test", "WWW.Loja-B.test.", "porta.test"):
            with self.subTest(host=host):
                self.assertEqual(self.run_check("--dominio", host, "--campo", "login").returncode, 0)

    def test_subdomain_and_parent_are_refused(self):
        for host in ("www.loja-a.test", "loja-b.test", "x.www.loja-b.test"):
            with self.subTest(host=host):
                self.assertEqual(self.run_check("--dominio", host, "--campo", "login").returncode, 3)
                self.assertFalse(self.sink.exists())

    def test_without_login_exits_3_and_runs_no_consumer(self):
        for host in ("nenhuma.test", "inseguro.test", "outraporta.test", "semesquema.test", "pessoal.test",
                     "nota.test", "a-loja-a.test"):
            with self.subTest(host=host):
                done = self.run_check("--dominio", host, "--campo", "login")
                self.assertEqual(done.returncode, 3)
                self.assertFalse(self.sink.exists())
                self.assert_no_secret(done)

    def test_ambiguous_exits_4(self):
        done = self.run_check("--dominio", "dupla.test", "--campo", "login")
        self.assertEqual(done.returncode, 4)
        self.assertFalse(self.sink.exists())

    def test_rejects_url_instead_of_host(self):
        for value in ("https://loja-a.test", "loja-a.test/conta", "loja-a.test:443", ""):
            with self.subTest(value=value):
                self.assertEqual(self.run_check("--dominio", value).returncode, 2)

    def test_dominio_excludes_item_and_buscar(self):
        self.assertEqual(self.run_check("--dominio", "loja-a.test", "--item", "x").returncode, 2)

    def test_consumer_env_has_no_vault_variables(self):
        consumer = [sys.executable, "-I", "-c", "import os,sys,json,pathlib; pathlib.Path(sys.argv[1]).write_text("
                    "json.dumps(sorted(k for k in os.environ if k.startswith(('BW_','VW_','HERMES_VW','BITWARDEN')))))",
                    str(self.sink)]
        done = subprocess.run([str(self.check), "--dominio", "loja-a.test", "--campo", "login", "--", *consumer],
                              env=self.env, capture_output=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.sink.read_text(), "[]")

    def test_existing_item_mode_still_works(self):
        done = self.run_check("--item", "loja-a.test", "--campo", "password")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.sink.read_bytes(), self.secret.encode())


if __name__ == "__main__":
    unittest.main()
