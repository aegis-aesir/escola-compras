"""Regressão da pesquisa adaptativa: catálogo simulado com o comportamento observado na Cocil
(04/12/2026): a busca exige todas as palavras no título, então consultas com os mínimos em prosa
ou com "18 L" separado voltam vazias, e "glasu semibrilho branco neve" lista 18 L e 3,6 L."""
import re
import unicodedata
import unittest

from catalog_search import CatalogProducts
from item_research import research
from product_match import requirements, validate_match

TINTA_18 = "https://www.cocil.com.br/tinta-acrilica-semibrilho-glasu-branco-neve-18l"
TINTA_36 = "https://www.cocil.com.br/tinta-acrilica-semibrilho-glasu-branco-neve-3-6l"
TITLES = {TINTA_18: "Tinta Acrilica Semibrilho Glasu Brilho Pratico Branco Neve 18L",
          TINTA_36: "Tinta Acrilica Semibrilho Glasu Brilho Pratico Branco Neve 3,6L"}
PAGES = {
    TINTA_18: TITLES[TINTA_18] + " Conteúdo: 18L. Por R$ 389,90 à vista no Pix. Parcelado 10x de R$ 38,99.",
    TINTA_36: TITLES[TINTA_36] + " Conteúdo: 3,6L. Por R$ 99,90 à vista. Compre junto: "
              "Tinta Acrilica Semibrilho Glasu Brilho Pratico Branco Neve 18L R$ 389,90.",
}


def words(text):
    text = unicodedata.normalize("NFKD", text.casefold())
    return set(re.findall(r"[a-z0-9,]+", "".join(c for c in text if not unicodedata.combining(c))))


def cocil_like(catalog_titles, calls):
    def search(domain, query, explore=False):
        calls.append((domain, query, explore))
        found = [{"url": url, "title": title} for url, title in catalog_titles.items() if words(query) <= words(title)]
        return CatalogProducts(found, confirmed_empty=not found)
    return search


def fooled_model(data):
    """Imita um modelo que aceita a página de 3,6 L usando o produto relacionado de 18 L como prova."""
    page = data["pages"][0]
    price = re.search(r"R\$ [\d.,]+", page["text"])[0]
    proof = "Tinta Acrilica Semibrilho Glasu Brilho Pratico Branco Neve 18L"
    return {"status": "verified", "sourceUrl": page["url"], "itemMatches": True, "unitMatches": True,
            "matchKind": "same", "matchProof": {k: [proof] for k in requirements(data)},
            "priceAmount": float(price[3:].replace(".", "").replace(",", ".")), "priceQuote": price,
            "currency": "BRL", "priceType": "total", "productQuote": page["title"],
            "freight": {"status": "not_shown"}}


def job(name, minimum, sites, brand=""):
    return {"key": {"requestId": "SIM-1", "jobId": "JOB-SIM", "itemIndex": 0, "revision": "r1", "attempt": 1},
            "researchCriteria": {"searchName": name, "minimumRequirements": minimum, "brandModel": brand,
                                 "authorizedSites": sites},
            "item": {"name": name, "quantity": 2, "unit": "lata"},
            "freightSimulation": {"cep": "69086-665", "quantity": 2}}


def decide_factory(category, reformulations=None, seen=None):
    def decide(prompt, ctx):
        if prompt.startswith("Classifique"):
            return {"categoria": category}
        if "resultados" in ctx:
            return {"urls": [row["url"] for row in ctx["resultados"]]}
        if "consultas" in prompt:
            if seen is not None:
                seen.append(ctx)
            return {"consultas": reformulations or []}
        return {}
    return decide


class AdaptiveSearchTest(unittest.TestCase):
    def run_tinta(self, calls):
        data = job("tinta glasu semibrilho branco neve 18L",
                   "Tinta acrílica semibrilho; cor branco neve; lata 18 L", ["cocil.com.br"])
        return research(data, decide_factory("outros"), None,
                        lambda url: {"title": TITLES[url], "text": PAGES[url]},
                        lambda args: validate_match(args, fooled_model(args)),
                        catalog_search=cocil_like(TITLES, calls))

    def test_reformulates_after_empty_catalog_and_keeps_exact_volume(self):
        calls = []
        result = self.run_tinta(calls)
        searches = [e for e in result["researchEvents"] if e["stage"] == "search"]
        self.assertEqual((searches[0]["code"], searches[0]["step"]), ("empty", "initial"))
        self.assertIn(("found", "reformulated"), [(e["code"], e["step"]) for e in searches])
        self.assertEqual([o["url"] for o in result["offers"]], [TINTA_18])
        self.assertEqual(result["offers"][0]["analysis"]["priceAmount"], 389.90)
        self.assertNotIn(TINTA_36, str(result["offers"]) + str(result["candidates"]))
        self.assertFalse(any(explore for *_, explore in calls))

    def test_3_6_l_page_citing_18_l_in_related_is_rejected(self):
        data = job("tinta glasu semibrilho branco neve 18L", "Tinta acrílica semibrilho", ["cocil.com.br"])
        data["pages"] = [{"url": TINTA_36, "title": TITLES[TINTA_36], "text": PAGES[TINTA_36]}]
        self.assertEqual(validate_match(data, fooled_model(data))["status"], "needs_review")
        data["pages"] = [{"url": TINTA_18, "title": TITLES[TINTA_18], "text": PAGES[TINTA_18]}]
        self.assertEqual(validate_match(data, fooled_model(data))["status"], "verified")

    def test_missing_freight_is_not_a_global_failure(self):
        result = self.run_tinta([])
        self.assertNotIn("retryableFailure", result)
        self.assertEqual(len(result["offers"]), 1)
        self.assertTrue(any(e["stage"] == "freight" and e["code"] == "not_shown" for e in result["researchEvents"]))
        self.assertTrue(any(e["stage"] == "price" and e["code"] == "found" for e in result["researchEvents"]))

    def test_other_product_uses_sanitized_model_reformulation(self):
        url = "https://produto.mercadolivre.com.br/MLB-1-papel-toalha"
        titles = {url: "Papel Toalha Interfolha Branco 20x21cm Fardo 1000 Folhas"}
        calls, seen = [], []
        decide = decide_factory("higiene", ["papel toalha interfolha site:evil.example token=abc", "PROMOÇÃO papel interfolha"], seen)
        def analyze(args):
            page = args["pages"][0]
            return validate_match(args, {"status": "verified", "sourceUrl": page["url"], "itemMatches": True,
                                         "matchKind": "same", "priceAmount": 89.9, "priceQuote": "R$ 89,90",
                                         "currency": "BRL", "priceType": "total", "productQuote": page["title"],
                                         "matchProof": {k: ["Papel Toalha Interfolha Branco 20x21cm"] for k in requirements(args)}})
        data = job("Papel toalha interfolha folha dupla 20 x 21 cm", "papel toalha interfolha branco 20x21cm", ["mercadolivre.com.br"])
        result = research(data, decide, None, lambda u: {"title": titles[u], "text": titles[u] + " R$ 89,90"}, analyze,
                          catalog_search=cocil_like(titles, calls))
        self.assertEqual([o["url"] for o in result["offers"]], [url])
        queries = [q for _, q, _ in calls]
        self.assertIn("papel toalha interfolha", queries)
        self.assertFalse(any("evil" in q or "token" in q or "PROMO" in q for q in queries))
        self.assertTrue(seen and "tentadas" in seen[0])
        for event in result["researchEvents"]:
            self.assertNotRegex(event.get("query", ""), r"evil|token|abc|PROMO")

    def test_bounded_attempts_and_single_exploration(self):
        calls = []
        data = job("produto inexistente xyz 5L", "produto inexistente xyz", ["cocil.com.br"])
        result = research(data, decide_factory("outros", ["produto xyz", "inexistente"]), None,
                          lambda u: {}, lambda a: {}, catalog_search=cocil_like({}, calls))
        self.assertLessEqual(len(calls), 5)
        self.assertEqual(sum(explore for *_, explore in calls), 1)
        self.assertEqual(result["offers"], [])
        self.assertNotIn("retryableFailure", result)

    def test_unreachable_store_stops_after_two_outages(self):
        calls = []
        def down(domain, query, explore=False):
            calls.append(query)
            raise OSError("navegador indisponível")
        data = job("tinta glasu semibrilho branco neve 18L", "tinta glasu semibrilho branco neve 18 L", ["cocil.com.br"])
        result = research(data, decide_factory("outros", ["glasu semibrilho branco neve"]), None,
                          lambda u: {}, lambda a: {}, catalog_search=down)
        self.assertEqual(len(calls), 2)
        self.assertTrue(result["retryableFailure"])


if __name__ == "__main__":
    unittest.main()
