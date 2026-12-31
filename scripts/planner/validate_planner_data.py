#!/usr/bin/env python3
"""Validate all generated planner JSON files against their JSON Schemas."""

import json
import sys
from pathlib import Path
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data" / "planner"
SCHEMA_DIR = DATA_DIR / "schemas"

TARGETS = [
    ("slots.json", "slots.schema.json"),
    ("curriculum.json", "curriculum.schema.json"),
    ("courses.json", "courses.schema.json"),
    ("rules.json", "rules.schema.json"),
]


def main() -> int:
    has_errors = False
    for data_name, schema_name in TARGETS:
        data_path = DATA_DIR / data_name
        schema_path = SCHEMA_DIR / schema_name
        if not data_path.exists():
            print(f"[FAIL] Missing {data_path}")
            has_errors = True
            continue
        with open(data_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        with open(schema_path, "r", encoding="utf-8") as f:
            schema = json.load(f)

        validator = Draft202012Validator(schema)
        errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))
        if errors:
            has_errors = True
            print(f"[FAIL] {data_name}: {len(errors)} validation error(s)")
            for err in errors[:10]:
                loc = ".".join(str(p) for p in err.path) or "<root>"
                print(f"  - {loc}: {err.message}")
        else:
            print(f"[OK]   {data_name} matches {schema_name}")

    return 1 if has_errors else 0


if __name__ == "__main__":
    sys.exit(main())
