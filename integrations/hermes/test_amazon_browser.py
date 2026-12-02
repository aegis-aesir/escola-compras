import json
import unittest
from amazon_browser import needs_browser, read_offer

URL = "https://www.amazon.com.br/Nobre/dp/B0HD9H5BCY"
GATE = "Clique no botão abaixo para continuar comprando"


class AmazonBrowserTest(unittest.TestCase):
    def test_trigger(self):
        self.assertTrue(needs_browser(URL, GATE))
        for url in (URL.replace(".br/", ".br.example/"), URL.replace("Nobre/dp", "ap"), URL.replace("https:", "http:")):
            self.assertFalse(needs_browser(url, GATE))
        self.assertFalse(needs_browser(URL, GATE + " · R$ 142,40"))

    def test_browser_flow(self):
        for states, expected_clicks in ((["offer"], 0), (["clicked", "offer"], 1),
                                        (["verification"], 0), (["variant"], 0)):
            seen = []
            def browse(script, **kwargs):
                def js(command):
                    seen.append(command)
                    state = states[len(seen)-1]
                    return json.dumps({"state":state, "title":"Dispenser", "text":"R$ 142,40"})
                outputs = []
                exec(script, {"new_tab":lambda url: self.assertEqual(url, URL.replace("Nobre/", "")),
                              "wait_for_load":lambda: None, "js":js, "print":outputs.append})
                return json.dumps({"success":True, "output":"\n".join(outputs)})
            answer = read_offer(URL, browse)
            self.assertEqual(len(seen), 1 + expected_clicks)
            self.assertEqual("text" in answer, states[-1] == "offer")
            if expected_clicks:
                self.assertIn("if (false &&",seen[1])
