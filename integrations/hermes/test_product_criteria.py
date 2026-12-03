import unittest
from product_match import requirements


class ProductCriteriaTest(unittest.TestCase):
    def test_equivalent_dispenser_has_only_authorized_minimum(self):
        checks = requirements({"item": {"name": "Dispenser em inox 300 m"},
                               "researchCriteria": {"allowSimilar": True, "minimumRequirements": "Dispenser de papel toalha"}})
        self.assertEqual(set(checks), {"identity", "minimum"})
        self.assertNotIn("300 m", checks["identity"])
        self.assertEqual(checks["minimum"], "Dispenser de papel toalha")

    def test_keyboard_brand_and_model_are_preserved_only_for_exact_search(self):
        job = {"item": {"name": "Kit teclado e mouse", "spec": "MK120 - 4294100", "brand": "INTELBRAS"},
               "researchCriteria": {"brandPolicy": "reference", "minimumRequirements": "Kit com fio"}}
        self.assertEqual(requirements(job)["original_brand"], "INTELBRAS")
        self.assertEqual(requirements(job)["original_spec"], "MK120 - 4294100")
        job["researchCriteria"]["allowSimilar"] = True
        self.assertEqual(set(requirements(job)), {"minimum", "identity"})
