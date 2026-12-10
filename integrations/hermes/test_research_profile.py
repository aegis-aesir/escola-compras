import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ADAPTER = Path(__file__).with_name("pesquisa-publica.py")


class ResearchProfileTest(unittest.TestCase):
    def request(self, env):
        return subprocess.run(
            [sys.executable, "-I", str(ADAPTER)],
            input=json.dumps({"op": "estimate_item", "key": {"jobId": "piloto"}}),
            text=True, env=env, capture_output=True, timeout=5,
        )

    def test_missing_profile_is_rejected_before_loading_hermes(self):
        result = self.request({})
        self.assertEqual(result.returncode, 1)
        self.assertIn("HERMES_HOME", json.loads(result.stdout)["error"])

    def test_remote_execution_requires_the_researcher_profile(self):
        with tempfile.TemporaryDirectory() as folder:
            operational = Path(folder) / "operacional"
            operational.mkdir()
            result = self.request({"HERMES_HOME": str(operational), "CEEA_REMOTE_RESEARCH": "1"})
        self.assertEqual(result.returncode, 1)
        self.assertEqual(json.loads(result.stdout), {"error": "perfil de pesquisa inválido"})
