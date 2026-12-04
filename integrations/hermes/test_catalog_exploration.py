import unittest
from unittest.mock import patch
from catalog_search import search_catalog


class CatalogExplorationTest(unittest.TestCase):
    def test_category_then_product_with_different_title(self):
        category = {"url":"https://infostore.com.br/perifericos","title":"Periféricos"}
        combo = {"url":"https://infostore.com.br/combo/p","title":"Combo USB MK120"}
        pages = [{"rows":[],"links":[{"url":"https://outra.example/","title":"Fora"},category]},
                 {"rows":[combo],"links":[]}]
        with patch("catalog_search.read_catalog_page",side_effect=pages) as read:
            result=search_catalog("infostore.com.br","kit teclado e mouse",None,
                                  lambda prompt,ctx: {"proxima":0})
        self.assertEqual(result,[combo])
        self.assertEqual(read.call_args.args[1],category["url"])
