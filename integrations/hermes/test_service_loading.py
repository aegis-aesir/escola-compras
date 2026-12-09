"""O serviço executa `python -I pesquisa-publica.py` e carrega os módulos com runpy (sem a pasta no sys.path)."""
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).parent


class ServiceLoadingTest(unittest.TestCase):
    def test_modules_load_in_isolated_mode(self):
        for name in ("item_research.py", "catalog_search.py", "store_browser.py", "product_match.py",
                     "google_browser.py", "shopping_discovery.py", "amazon_browser.py", "store_login.py"):
            with self.subTest(name=name):
                code = f"from runpy import run_path; run_path({str(HERE / name)!r})"
                done = subprocess.run([sys.executable, "-I", "-c", code], cwd="/", capture_output=True, text=True)
                self.assertEqual(done.returncode, 0, done.stderr[-400:])
        self.assertTrue((HERE / "analysisInstructions.txt").is_file())


if __name__ == "__main__":
    unittest.main()
