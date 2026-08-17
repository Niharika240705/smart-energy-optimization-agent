#!/usr/bin/env python3
"""Compatibility wrapper — dashboard feed is built by engineer_features.py.

Reads PJM hourly CSVs from PJM_DATA_DIR (default: <repo>/archive).
"""
from __future__ import annotations

import runpy
from pathlib import Path

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).with_name("engineer_features.py")), run_name="__main__")
