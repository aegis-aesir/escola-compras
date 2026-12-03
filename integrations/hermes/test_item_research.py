import unittest
from item_research import research as run_research


def research(data, decide, *args):
    def classify_or_decide(prompt, context):
        if prompt.startswith("Classifique"):
            return {"tecnologia": False}
        return decide(prompt, context)
    return run_research(data, classify_or_decide, *args)


class ItemResearchTest(unittest.TestCase):
    def test_incompatible_refill_triggers_new_search(self):
        queries = []
        def decide(prompt, context):
            if "resultados" in context:
                return {"urls": [r["url"] for r in context["resultados"]]}
            if context["tentativa"] == 2:
                self.assertIn("refil", str(context["historico"]))
            return {"queries": [str(context["tentativa"])]}
        def search(query):
            queries.append(query)
            hosts = ["refil"] if query == "1" else ["loja-a", "loja-b"]
            return [{"url":"https://" + host + ".example/item", "title":host} for host in hosts]
        def analyze(data):
            if data["pages"][0]["title"] == "refil":
                return {"status":"needs_review", "reason":"É um refil."}
            return {"status":"verified", "deliveryQuote":"entrega inventada"}
        data = {"key":{"revision":"r1"}, "item":{"name":"Toalheiro", "quantity":2}}
        result = research(data, decide, search, lambda url:{"text":"Oferta da loja"}, analyze)
        self.assertEqual(queries, ["1","2"])
        self.assertEqual(result["key"], data["key"])
        self.assertEqual(len(result["offers"]), 2)
        self.assertTrue(all(p["deliveryQuote"] is None for p in result["offers"]))

    def test_sector_listing_checked_before_search(self):
        url = "https://loja.example/tinta-123"
        def unavailable(*args):
            raise RuntimeError("indisponível")
        def analyze(data):
            self.assertEqual(data["pages"][0]["url"], url)
            self.assertEqual(data["item"]["name"], "Tinta 123")
            return {"status": "verified"}
        result = research({"key": {}, "item": {"name": "Tinta 123"},
                           "sectorSources": [{"url": url, "supplier": "Loja"}]},
                          unavailable, unavailable, lambda url: {"text": "Tinta 123 R$ 39"}, analyze)
        self.assertEqual([p["url"] for p in result["offers"]], [url])

    def test_technology_store_priority(self):
        for local_match in [True, False]:
            with self.subTest(local_match=local_match):
                queries, opened = [], []
                external = "https://outra.example/tinta"
                def decide(prompt, context):
                    if prompt.startswith("Classifique"):
                        return {"tecnologia": True, "termos": "Epson T544"}
                    if "resultados" in context:
                        return {"urls": [row["url"] for row in context["resultados"]]}
                    return {"queries": ["Epson T544"]}
                def search(query):
                    queries.append(query)
                    if query.startswith("site:"):
                        host = query.split()[0][5:]
                        return [{"url": "https://" + host + "/tinta"}, {"url": external}]
                    return []
                def extract(url):
                    opened.append(url)
                    return {"text": "Anúncio de teste"}
                def analyze(data):
                    url = data["pages"][0]["url"]
                    valid = url == external or (local_match and "truedata.com.br" in url)
                    return {"status": "verified" if valid else "needs_review"}
                result = run_research({"key": {}, "item": {"name": "Tinta"},
                                       "sectorSources": [{"url": external}]},
                                      decide, search, extract, analyze)
                self.assertEqual(set(queries[:2]), {"site:infostore.com.br Epson T544", "site:truedata.com.br Epson T544"})
                self.assertEqual(len(result["offers"]), 1)
                if local_match:
                    self.assertEqual(len(queries), 2)
                    self.assertNotIn(external, opened)
                else:
                    self.assertEqual(opened.index(external), 2)

    def test_outage_is_retryable(self):
        def offline(query):
            raise OSError()
        with self.assertRaises(RuntimeError):
            research({"item":{}}, lambda *args:{"queries":["teste"]}, offline, None, None)


class StoreBrowserTest(unittest.TestCase):
    def test_reads_public_store_only(self):
        from store_browser import read_public_offer
        import json
        calls = []
        def browse(code, **options):
            calls.append(code)
            page = {"title":"Dispenser em bobina", "text":"Dispenser em bobina. Preço de teste."}
            return json.dumps({"success":True, "output":json.dumps(page)})
        self.assertEqual(read_public_offer("https://lojasqueiroz.com.br.example/p",browse), {})
        self.assertEqual(read_public_offer("https://www.lojasqueiroz.com.br/dispenser/p",browse)["title"], "Dispenser em bobina")
        self.assertEqual(len(calls), 1)
