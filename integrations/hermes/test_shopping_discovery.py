"""Links e fichas fictícias. Nenhuma chamada aos serviços externos."""
import json
import unittest
from pathlib import Path
from runpy import run_path

HERE = Path(__file__).parent
URL = "https://www.cocil.com.br/tintas/glasu-branco-neve-18l"
TITLE = "Tinta Glasu Branco Neve Semibrilho 18 L — 1 lata"


def fixture(title=TITLE, visible="À vista R$ 389,90", price="389.90"):
    product = {"@type": "Product", "name": title,
               "offers": {"@type": "Offer", "price": price, "priceCurrency": "BRL"}}
    return (f'<script type="application/ld+json">{json.dumps(product)}</script>'
            f'<main itemscope itemtype="https://schema.org/Product"><h1>{title}</h1>'
            f'<p itemprop="price">{visible}</p></main><aside>Outra cor: R$ 389,90</aside>')


class ShoppingTest(unittest.TestCase):
    def setUp(self):
        self.shopping = run_path(str(HERE / "shopping_discovery.py"))

    def test_card_only_discovers(self):
        read = self.shopping["read_product"]
        self.assertEqual(read(fixture())["total"], 389.90)
        for visible in ("10x de R$ 38,99", "10x de R$ 389,90", "Economize R$ 389,90",
                        "Frete R$ 389,90", "R$ 389,90 por mês", ""):
            with self.subTest(visible=visible):
                self.assertIsNone(read(fixture(visible=visible)))

    def test_link_policy(self):
        sanitize = self.shopping["merchant_url"]
        allowed = {"cocil.com.br"}
        self.assertEqual(sanitize(URL + "?token=abc#x", allowed)[0], URL)
        for url in ("https://localhost/abc", "https://127.0.0.1/abc", "https://[::1]/abc",
                    "https://cocil.com.br.evil.test/p", "https://cocil.com.br@evil.test/p",
                    "https://cocil.com.br:8443/p", "https://www.google.com/url?url=" + URL,
                    "http://cocil.com.br/p", "https://cocil.com.br/a/../checkout",
                    "https://cocil.com.br/a%2fcheckout", "https://cocil.com.br/cart/add"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                sanitize(url, allowed)

    def test_open_checks_redirect_before_second_request(self):
        calls = []
        def request(url):
            calls.append(url)
            return 302, "//localhost/private", ""
        with self.assertRaises(ValueError):
            self.shopping["open_merchant"](URL, "cocil.com.br", request)
        self.assertEqual(calls, [URL])

    def test_dns_must_resolve_to_public_unicast(self):
        for ip in ("10.0.0.1", "127.0.0.1", "169.254.169.254", "::1", "::ffff:192.168.1.1", "224.0.0.1"):
            with self.subTest(ip=ip), self.assertRaises(ValueError):
                self.shopping["public_addresses"]("cocil.com.br", lambda *_: [(None, None, None, "", (ip, 443))])


if __name__ == "__main__":
    unittest.main()
