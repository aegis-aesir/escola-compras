"""Integration tests on the research VM, using only local about:blank pages."""
import json
import subprocess
import unittest
from urllib.request import Request, urlopen
from task_browser import task_browser


def pages(url):
    with urlopen(url + "/json/list", timeout=3) as response:
        return {row["id"] for row in json.load(response) if row["type"] == "page"}


class Lifetime(unittest.TestCase):
    def exercise(self, outcome):
        shared = "http://127.0.0.1:9324"
        baseline = pages(shared)
        with task_browser() as other:
            unrelated = pages(other)
            try:
                with task_browser() as own:
                    first = pages(own)
                    with urlopen(Request(own + "/json/new?about:blank", method="PUT"), timeout=3):
                        pass
                    self.assertEqual(len(pages(own)), len(first) + 1)
                    if outcome == "timeout":
                        subprocess.run(["sleep", "3"], timeout=0.05)
                    if outcome == "error":
                        raise ValueError("fixture")
            except (ValueError, subprocess.TimeoutExpired) as exc:
                self.assertIsInstance(exc, ValueError if outcome == "error" else subprocess.TimeoutExpired)
            with self.assertRaises(OSError):
                pages(own)
            self.assertEqual(pages(other), unrelated)
        self.assertEqual(pages(shared), baseline)
        print(outcome, "shared pages", len(baseline), "->", len(pages(shared)))

    def test_success(self):
        self.exercise("success")

    def test_error(self):
        self.exercise("error")

    def test_timeout(self):
        self.exercise("timeout")


if __name__ == "__main__":
    unittest.main()
