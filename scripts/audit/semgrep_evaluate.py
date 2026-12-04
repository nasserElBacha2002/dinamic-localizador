#!/usr/bin/env python3
"""Evaluate Semgrep JSON output for audit / CI status."""

from __future__ import annotations

import json
import sys
from pathlib import Path

_NON_BLOCKING_ERROR_TYPES = frozenset({"PartialParsing"})


def evaluate(path: Path) -> tuple[str, int, int]:
    if not path.is_file() or path.stat().st_size == 0:
        return "error", 0, -1
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return "error", 0, -1

    findings = len(data.get("results") or [])
    errors: list[dict] = []
    for err in data.get("errors") or []:
        err_type = err.get("type")
        if isinstance(err_type, list):
            err_type = err_type[0] if err_type else ""
        if err_type in _NON_BLOCKING_ERROR_TYPES:
            continue
        errors.append(err)
    error_count = len(errors)

    if findings > 0:
        return "findings", findings, error_count
    if error_count > 0:
        return "error", findings, error_count
    return "pass", findings, error_count


def main() -> int:
    path = Path(sys.argv[1])
    status, findings, errors = evaluate(path)
    print(f"{status}\t{findings}\t{errors}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())