#!/usr/bin/env python3
"""Build featured PJME table + src/data/pjmFeed.json."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from energy_opt.anomaly import fit_anomaly_baselines  # noqa: E402
from energy_opt.config import PJM_DATA_DIR, SYSTEM_CSV  # noqa: E402
from energy_opt.features import save_features_and_feed  # noqa: E402


def main() -> None:
    csv_path = PJM_DATA_DIR / SYSTEM_CSV
    if not csv_path.exists():
        raise FileNotFoundError(
            f"PJM CSVs not found at {PJM_DATA_DIR} (expected {SYSTEM_CSV}). "
            "Set PJM_DATA_DIR to the Hackathon archive/ folder."
        )
    print(f"PJM_DATA_DIR={PJM_DATA_DIR}")
    df = save_features_and_feed()
    fit_anomaly_baselines(df)
    print("Feature engineering complete.")


if __name__ == "__main__":
    main()
