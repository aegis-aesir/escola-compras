import unittest

from item_research import catalog_terms
from product_match import requirements, validate_match


class CatalogVolumeTest(unittest.TestCase):
    def test_description_contains_the_criteria(self):
        name = "tinta glasu semibrilho branco neve 18L"
        self.assertEqual(catalog_terms(name, "Glasu", "18 L; branco neve; semibrilho"), name)
        self.assertEqual(catalog_terms("lata de 3,6L", "", "6 L"), "lata de 3,6L 6 L")
        self.assertEqual(catalog_terms("tinta", "Marca", "sem odor; azul"), "tinta Marca sem odor azul")

    def verdict(self, title, proof):
        url = "https://example.test/item"
        data = {"item": {"name": "Tinta"}, "researchCriteria": {"minimumRequirements": "18 L"},
                "pages": [{"url": url, "title": title, "text": title + " " + proof}]}
        return validate_match(data, {"status": "verified", "sourceUrl": url, "matchKind": "same",
                               "itemMatches": True, "matchProof": {k: [proof] for k in requirements(data)}})["status"]

    def test_other_size_is_not_proof_even_if_related_product_mentions_target(self):
        self.assertEqual(self.verdict("Tinta 3,6L", "Outra opção 18 L"), "needs_review")
        self.assertEqual(self.verdict("Tinta 3,6L", "Tinta 3,6L"), "needs_review")

    def test_matching_volume_with_different_unit(self):
        self.assertEqual(self.verdict("Tinta 18L", "Conteúdo 18000 ml"), "verified")
