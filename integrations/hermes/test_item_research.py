import unittest
from item_research import research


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
