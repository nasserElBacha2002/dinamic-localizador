#!/usr/bin/env python3
"""Unit tests for semgrep_evaluate.py"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

AUDIT_SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AUDIT_SCRIPTS))

from semgrep_evaluate import evaluate  # noqa: E402


class SemgrepEvaluateTests(unittest.TestCase):
    def write_payload(self, payload: dict) -> Path:
        handle = tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False, encoding="utf-8")
        json.dump(payload, handle)
        handle.close()
        self.addCleanup(lambda: Path(handle.name).unlink(missing_ok=True))
        return Path(handle.name)

    def test_pass_empty(self) -> None:
        path = self.write_payload({"results": [], "errors": []})
        self.assertEqual(evaluate(path), ("pass", 0, 0))

    def test_findings(self) -> None:
        path = self.write_payload({"results": [{"check_id": "x"}], "errors": []})
        self.assertEqual(evaluate(path)[0], "findings")

    def test_partial_parsing_ignored(self) -> None:
        path = self.write_payload(
            {
                "results": [],
                "errors": [{"type": "PartialParsing", "message": "syntax"}],
            }
        )
        self.assertEqual(evaluate(path), ("pass", 0, 0))

    def test_partial_parsing_list_type_ignored(self) -> None:
        path = self.write_payload(
            {
                "results": [],
                "errors": [{"type": ["PartialParsing"], "message": "syntax"}],
            }
        )
        self.assertEqual(evaluate(path), ("pass", 0, 0))

    def test_blocking_error(self) -> None:
        path = self.write_payload(
            {
                "results": [],
                "errors": [{"type": "Timeout", "message": "slow"}],
            }
        )
        self.assertEqual(evaluate(path)[0], "error")

    def test_missing_file(self) -> None:
        self.assertEqual(evaluate(Path("/nonexistent/semgrep.json")), ("error", 0, -1))


if __name__ == "__main__":
    unittest.main()