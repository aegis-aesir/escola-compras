import unittest
from item_research import research
from catalog_search import CatalogProducts


class ResearchEventsTest(unittest.TestCase):
    def run_item(self, catalogs, extract=lambda url:{}, analyze=lambda args:{}):
        def decide(prompt, ctx):
            if "resultados" in ctx:
                return {"urls":[row["url"] for row in ctx["resultados"]]}
            return {"categoria":"informatica"}
        job = {"key":{"requestId":"SIM","jobId":"teste","itemIndex":0,"revision":"r1","attempt":1},
               "researchCriteria":{"searchName":"kit teclado","minimumRequirements":"com fio",
                                   "authorizedSites":["infostore.com.br","truedata.com.br"]},
               "item":{"quantity":2,"unit":"un."},"freightSimulation":{"quantity":2,"cep":"69086-665"}}
        return research(job,decide,None,extract,analyze,catalog_search=catalogs)

    def test_partial_and_sanitization(self):
        def catalog(store, _terms, **_):
            if store=="infostore.com.br":
                raise TimeoutError("private Cookie X TEST")
            return [{"url":"https://www.truedata.com.br/p?session=SENSITIVE","title":"Kit"}]
        result=self.run_item(catalog,lambda _url:{"text":"Produto a R$ 100"},lambda _: {
            "status":"verified","priceQuote":"R$ 100","priceAmount":100,"freight":{"status":"not_shown"}})
        self.assertEqual(len(result["offers"]),1)
        events=result["researchEvents"]
        self.assertNotIn("private",str(events)); self.assertNotIn("SENSITIVE",str(events))
        self.assertIn(("infostore.com.br","search","timeout"),[(e["store"],e["stage"],e["code"]) for e in events])
        self.assertTrue(any(e["stage"]=="freight" and e["code"]=="not_shown" for e in events))

    def test_empty_requires_explicit_message(self):
        result=self.run_item(lambda store,_,**__:CatalogProducts([],store=="truedata.com.br"))
        self.assertEqual({e["store"]:e["code"] for e in result["researchEvents"] if e["stage"]=="search"},
                         {"infostore.com.br":"unconfirmed","truedata.com.br":"empty"})
    def test_transport_outage(self):
        def unavailable(*_, **__):
            raise OSError("private text")
        result=self.run_item(unavailable)
        self.assertTrue(result["retryableFailure"])
        self.assertTrue(any(e["stage"]=="search" and e["code"]=="unavailable" for e in result["researchEvents"]))
        self.assertNotIn("private",str(result))
    def test_block_and_incompatibility(self):
        def catalog(store,_,**__):
            return [{"url":"https://"+store+"/p","title":"Produto"}]
        def page(url):
            return {"diagnostic":"blocked","browserIssue":"login"} if "truedata" in url else {"text":"Refil interfolha"}
        def analyze(_):
            return {"status":"needs_review","itemMatches":False,"contradictionQuote":"Refil interfolha"}
        result=self.run_item(catalog,page,analyze)
        self.assertEqual(result["offers"],[])
        self.assertTrue(any(e["stage"]=="open" and e["code"]=="blocked" for e in result["researchEvents"]))
        self.assertTrue(any(e["stage"]=="validation" and e["code"]=="incompatible" for e in result["researchEvents"]))
