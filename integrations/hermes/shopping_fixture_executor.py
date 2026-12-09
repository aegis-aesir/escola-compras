"""Executor de teste para ponte --check. Socket e respostas de loja locais."""
import json
import os
import sys
import tempfile
import threading
import socket
import unittest
from pathlib import Path
from runpy import run_path

HERE = Path(__file__).parent
research = run_path(str(HERE / "item_research.py"))["research"]
shopping = run_path(str(HERE / "shopping_discovery.py"))
match = run_path(str(HERE / "product_match.py"))
data = json.load(sys.stdin)
case = data["key"]["revision"]

TITLE = "Tinta Glasu Branco Neve Semibrilho 18 L — 1 lata"
ROOT = "https://www.cocil.com.br/tintas/"
PAGES = {
    "glasu-branco-neve-18l": (TITLE, "R$ 389,90"),
    "glasu-branco-neve-3-6l": (TITLE.replace("18 L", "3,6 L"), "R$ 100,00"),
    "glasu-marfim-18l": (TITLE.replace("Branco Neve", "Marfim"), "R$ 150,00"),
    "glasu-branco-gelo-18l": (TITLE.replace("Neve", "Gelo"), "R$ 170,00"),
    "glasu-so-parcela": (TITLE, "10x de R$ 38,99"),
}
catalog_calls = []


def catalog(domain, query, **options):
    catalog_calls.append(domain)
    if case == "fixture-preserve-direct":
        return [{"url": ROOT + "catalogo-direto"}]
    return []


def decide(prompt, context):
    if prompt.startswith("Classifique"):
        return {"categoria": "outros"}
    return {"urls": [row["url"] for row in context.get("resultados", [])], "consultas": []}


def analyze(payload):
    page = payload["pages"][0]
    if page["url"].endswith("/catalogo-direto"):
        total, price = 420.0, "R$ 420,00"
    else:
        total = float(PAGES[page["url"].rsplit("/", 1)[-1]][1][3:].replace(",", "."))
        price = page["text"].splitlines()[-1]
    title = page["title"]
    if "Marfim" in title or "Gelo" in title:
        return {"status": "needs_review", "itemMatches": False}
    answer = {"status": "verified", "itemMatches": True, "unitMatches": True, "unit": "lata",
              "unitQuote": "1 lata", "packageQuantity": 1, "priceType": "total", "currency": "BRL",
              "priceAmount": total, "priceQuote": price, "sourceUrl": page["url"],
              "productQuote": title, "productName": title, "reason": "Produto e embalagem ficam explícitos na ficha.",
              "matchKind": "same", "matchProof": {key: [title] for key in match["requirements"](payload)}}
    return match["validate_match"](payload, answer)


def open_merchant(url, store):
    def fetch(candidate):
        title, price = PAGES[candidate.rsplit("/", 1)[-1]]
        return 200, None, (f'<section class="pageProduct-info"><h1>{title}</h1>'
                           f'<div class="PrecoPrincipal">{price}</div></section>'
                           '<aside>Produto relacionado: R$ 99,99</aside>')
    return shopping["open_merchant"](url, store, fetch)


def serve(server):
    with server.accept()[0] as client, client.makefile("rb") as stream:
        request = json.loads(stream.readline())
        sample = unittest.TestCase()
        sample.assertEqual(request["source"], "google_shopping")
        sample.assertEqual(request["market"], "BR")
        sample.assertIn("18 L", request["query"])
        sample.assertNotIn("http", request["query"])
        sample.assertNotIn("389", request["query"])
        rows = [{"url": ROOT + path + "?tracking=SECRET#fragment", "price": "R$ 0,01"} for path in PAGES]
        client.sendall(json.dumps({"source": "google_shopping", "status": "ok",
                                   "results": [] if case == "fixture-empty" else rows}).encode() + b"\n")


with tempfile.TemporaryDirectory() as temp, socket.socket(socket.AF_UNIX) as server:
    os.environ["CEEA_SHOPPING_SOCKET"] = temp + "/shopping.sock"
    if case not in ("fixture-unavailable", "fixture-preserve-direct"):
        server.bind(os.environ["CEEA_SHOPPING_SOCKET"])
        server.listen()
        thread = threading.Thread(target=serve, args=(server,), daemon=True)
        thread.start()
    result = research(data, decide, None,
                      lambda _: {"title": TITLE, "text": TITLE + "\nR$ 420,00"},
                      analyze, catalog_search=catalog,
                      shopping=lambda *args: shopping["search_shopping"](
                          *args, search=shopping["discover"], open_page=open_merchant))
    if not catalog_calls:
        raise AssertionError("O Shopping suprimiu o catálogo direto.")
    print(json.dumps(result))
