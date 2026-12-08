#!/usr/bin/env python3
"""Merge a JSON batch (given on stdin, UTF-8) into zh_hanzi.json."""
import json, sys, os

path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "zh_hanzi.json")
batch = json.loads(sys.stdin.buffer.read().decode("utf-8"))
try:
    with open(path, encoding="utf-8") as f:
        existing = json.load(f)
except FileNotFoundError:
    existing = {}
existing.update(batch)
with open(path, "w", encoding="utf-8") as f:
    json.dump(existing, f, ensure_ascii=False, indent=1, sort_keys=True)
print(f"merged {len(batch)} entries, total now {len(existing)}")
