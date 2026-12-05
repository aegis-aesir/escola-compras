import unittest
from item_research import research_pass as run_research, research as by_criteria


def research(data, decide, *args):
    def classify_or_decide(prompt, context):
        if prompt.startswith("Classifique"):
            return {"categoria": "outros", "termos":"teste"}
        return decide(prompt, context)
    search, extract, analyze = args
    data = {**data, "researchCriteria":{"authorizedSites":["amazon.com.br","mercadolivre.com.br","google"]}}
    return run_research(data, classify_or_decide, search, extract, analyze,
                        browser_search=lambda q: {"results": search(q)}, catalog_search=lambda *args, **kw: [])


class ItemResearchTest(unittest.TestCase):
    def test_edited_criteria_in_both_passes(self):
        for similar in (False, True):
            terms=[]
            criteria=dict(searchName="kit teclado e mouse",brandModel="Logitech MK120",
                          minimumRequirements="com fio",allowSimilar=similar,authorizedSites=["infostore.com.br"])
            def decide(prompt, ctx):
                self.assertNotIn("INTELBRAS",str(ctx))
                return {"categoria":"informatica"}
            by_criteria({"key":{},"item":{"name":"INTELBRAS"},"researchCriteria":criteria},
                        decide,None,None,None,catalog_search=lambda domain,q,**kw: terms.append(q) or [])
            # The first query of each pass keeps the configured criteria; reformulations are bounded.
            self.assertEqual(terms[0],"kit teclado e mouse Logitech MK120 com fio")
            if similar:
                self.assertIn("kit teclado e mouse com fio",terms)
            self.assertLessEqual(len(terms),10)
            self.assertTrue(all(w in "kit teclado e mouse Logitech MK120 com fio" for q in terms for w in q.split()))

    def test_incompatible_refill_triggers_new_search(self):
        queries = []
        def decide(prompt, context):
            if "resultados" in context:
                return {"urls": [r["url"] for r in context["resultados"]]}
            if context["tentativa"] == 3:
                self.assertIn("refil", str(context["historico"]))
            return {"queries": [str(context["tentativa"])]}
        def search(query):
            queries.append(query)
            hosts = ["refil"] if query == "2" else ["loja-a", "loja-b"]
            return [{"url":"https://" + ("mercadolivre.com.br" if host=="loja-b" else "amazon.com.br") + "/" + host, "title":host} for host in hosts]
        def analyze(data):
            if data["pages"][0]["title"] == "refil":
                return {"status":"needs_review", "reason":"É um refil."}
            return {"status":"verified", "deliveryQuote":"entrega inventada"}
        data = {"key":{"revision":"r1"}, "item":{"name":"Toalheiro", "quantity":2}}
        result = research(data, decide, search, lambda url:{"text":"Oferta da loja"}, analyze)
        self.assertEqual(queries, ["2","3"])
        self.assertEqual(result["key"], data["key"])
        self.assertEqual(len(result["offers"]), 2)
        self.assertTrue(all(p["deliveryQuote"] is None for p in result["offers"]))

    def test_sector_listing_checked_before_search(self):
        url = "https://amazon.com.br/tinta-123"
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

    def test_store_routes(self):
        for category, match, expected, fallback in [
            ("tinta", False, ["tecmasternet.com"], False),
            ("informatica", True, ["infostore.com.br","truedata.com.br"], False),
            ("informatica", False, ["infostore.com.br","truedata.com.br","mercadolivre.com.br","amazon.com.br"], True),
            ("higiene", False, ["lojasqueiroz.com.br","cocil.com.br","mercadolivre.com.br","amazon.com.br"], True),
        ]:
            with self.subTest(category=category, match=match):
                catalogs, web, opened = [], [], []
                def decide(prompt, context):
                    if prompt.startswith("Classifique"):
                        return {"categoria":category,"termos":"modelo"}
                    if "resultados" in context:
                        return {"urls":[row["url"] for row in context["resultados"]]}
                    return {"queries":["outras lojas"]}
                def catalog(domain, terms, **kw):
                    catalogs.append(domain)
                    return [{"url":"https://" + domain + "/produto"}]
                def google(query):
                    self.assertCountEqual(catalogs, expected)
                    web.append(query)
                    return {"results":[]}
                run_research({"key":{}, "item":{"name":"modelo"}, "researchCriteria":{"authorizedSites":expected+(["google"] if fallback else [])}}, decide, lambda q: [],
                             lambda url: opened.append(url) or {"text":"anúncio"},
                             lambda data: {"status":"verified" if match else "needs_review"},
                             google, catalog)
                self.assertCountEqual(catalogs, expected)
                self.assertEqual(bool(web), fallback)
                self.assertCountEqual(opened, ["https://" + h + "/produto" for h in expected])

    def test_outage_is_retryable(self):
        def offline(query):
            raise OSError()
        with self.assertRaises(RuntimeError):
            research({"item":{"name":"teste"}}, lambda *args:{"queries":["teste"]}, offline, None, None)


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
