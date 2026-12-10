"""审计 12：校验工具必须把用例失败传给调用它的测试流水线。"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SchemaExitCodeTests(unittest.TestCase):
    def run_validation(self, schema_dir):
        return subprocess.run(
            [sys.executable, str(ROOT / 'tools/validate_schemas.py'), str(schema_dir)],
            capture_output=True, text=True, check=False,
        )

    def test_current_vectors_pass(self):
        result = self.run_validation(ROOT / 'schemas/core')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('ALL OK', result.stdout)

    def test_mismatched_vector_fails_process(self):
        with tempfile.TemporaryDirectory(prefix='pqw-schema-test-') as tmp:
            shutil.copytree(ROOT / 'schemas/core', tmp, dirs_exist_ok=True)
            manifest = Path(tmp) / 'examples/manifest.json'
            cases = json.loads(manifest.read_text())
            cases[0]['expect'] = 'invalid'
            manifest.write_text(json.dumps(cases))
            result = self.run_validation(tmp)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('FAILURES', result.stdout)


if __name__ == '__main__':
    unittest.main()
