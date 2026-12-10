import contextlib
import io
import json
import runpy
import sys
import os
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch

URL = "https://www.cocil.com.br/tintas/produto"
EXECUTOR = Path(__file__).with_name("pesquisa-publica.py")


class CocilPriceTest(unittest.TestCase):
    def extract(self, url, browser_page):
        web = ModuleType("tools.web_tools")
        web.web_search_tool = Mock()
        web.web_extract_tool = Mock()

        async def markdown(*args):
            return json.dumps({"results": [{"content": "Economize R$ 12,00\nRelacionado R$ 34,00"}]})

        web.web_extract_tool.side_effect = markdown
        browser = ModuleType("tools.browser_use_cli")
        browser.browser_exec = Mock(return_value=json.dumps(
            {"success": True, "output": json.dumps(browser_page, ensure_ascii=False, separators=(",", ":"))}))
        raw = io.BytesIO(json.dumps({"op": "extract", "url": url}).encode())
        output = io.StringIO()
        with patch.dict(os.environ, {"HERMES_HOME": str(EXECUTOR.parent)}), patch.object(sys, "path", list(sys.path)), patch.dict(sys.modules, {"hermes_bootstrap": ModuleType("hermes_bootstrap"),
                                     "tools.web_tools": web, "tools.browser_use_cli": browser}):
            with patch.object(sys, "stdin", SimpleNamespace(buffer=raw)), contextlib.redirect_stdout(output):
                runpy.run_path(str(EXECUTOR))
        return json.loads(output.getvalue()), browser.browser_exec, web.web_extract_tool

    def test_public_reader_replaces_nonempty_markdown(self):
        page, browse, markdown = self.extract(URL, {"title": "Tinta Glasu 18L", "text": "Tinta Glasu 18L\nR$ 71,23"})
        self.assertEqual(page["text"], "Tinta Glasu 18L\nR$ 71,23")
        self.assertEqual(page["reader"], "cocil-dom")
        browse.assert_called_once()
        markdown.assert_not_called()

    def test_missing_price_does_not_reuse_markdown(self):
        page, _, _ = self.extract(URL, {"title": "Tinta Glasu 18L"})
        self.assertEqual(page["diagnostic"], "no_price")
        self.assertFalse(page.get("text"))
        self.assertIn("preço principal", page["browserIssue"])

    def test_other_store_keeps_markdown(self):
        page, browse, _ = self.extract("https://disbralam.com.br/produto", {})
        self.assertIn("Relacionado R$ 34,00", page["text"])
        browse.assert_not_called()
