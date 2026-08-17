#!/usr/bin/env python3
"""Train and persist the next-hour LightGBM forecast model."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from energy_opt.anomaly import fit_anomaly_baselines  # noqa: E402
from energy_opt.config import FEATURES_PATH, FORECAST_MODEL_PATH, PJM_DATA_DIR  # noqa: E402
from energy_opt.features import load_featured  # noqa: E402
from energy_opt.forecast import train_forecast_model  # noqa: E402


def main() -> None:
    print(f"PJM_DATA_DIR={PJM_DATA_DIR}")
    print(f"FEATURES_PATH={FEATURES_PATH}")
    df = load_featured()
    metrics = train_forecast_model(df)
    fit_anomaly_baselines(df)
    print(f"FORECAST_MODEL_PATH={FORECAST_MODEL_PATH}")
    print(json.dumps(metrics, indent=2, default=str))


if __name__ == "__main__":
    main()
