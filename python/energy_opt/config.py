from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
MODEL_DIR = ROOT / "models"


def _resolve_pjm_dir() -> Path:
    env = os.environ.get("PJM_DATA_DIR")
    candidates = [
        Path(env).expanduser() if env else None,
        ROOT / "archive",
        ROOT / "archieve",
    ]
    for path in candidates:
        if path is not None and (path / "PJME_hourly.csv").exists():
            return path.resolve()
    fallback = Path(env).expanduser() if env else ROOT / "archive"
    return fallback.resolve()


PJM_DATA_DIR = _resolve_pjm_dir()

SYSTEM_ZONE = "PJME"
SYSTEM_CSV = "PJME_hourly.csv"
WEATHER_LAT = 39.9526
WEATHER_LON = -75.1652
WEATHER_TZ = "America/New_York"

AS_OF = "2018-01-01 14:00:00"
PEAK_START_HOUR = 17
PEAK_END_HOUR = 21
ANOMALY_ZSCORE = 2.75

PEAK_TARIFF_INR_PER_MWH = 4500.0
OFFPEAK_TARIFF_INR_PER_MWH = 2500.0
DEMAND_INR_PER_MW_MONTH = 850_000.0
BILLING_DAYS = 30
# Demo campus ≈ 0.5% of PJME so ₹ savings match a building/campus, not the RTO.
CAMPUS_SHARE_OF_PJME = 0.005

FEATURE_COLUMNS = [
    "hour",
    "day_of_week",
    "is_weekend",
    "is_holiday",
    "is_peak_hour",
    "is_offpeak_hour",
    "month",
    "season_code",
    "hour_sin",
    "hour_cos",
    "lag_1",
    "lag_24",
    "lag_168",
    "temperature_c",
    "humidity_pct",
    "price_inr_per_mwh",
]

ZONE_FILES: dict[str, tuple[str, str]] = {
    "AEP": ("AEP_hourly.csv", "American Electric Power"),
    "COMED": ("COMED_hourly.csv", "ComEd"),
    "DAYTON": ("DAYTON_hourly.csv", "Dayton Power & Light"),
    "DEOK": ("DEOK_hourly.csv", "Duke Energy Ohio/Kentucky"),
    "DOM": ("DOM_hourly.csv", "Dominion"),
    "DUQ": ("DUQ_hourly.csv", "Duquesne Light"),
    "EKPC": ("EKPC_hourly.csv", "East Kentucky Power"),
    "FE": ("FE_hourly.csv", "FirstEnergy"),
    "PJME": ("PJME_hourly.csv", "PJM East"),
    "PJMW": ("PJMW_hourly.csv", "PJM West"),
}

FORECAST_MODEL_PATH = MODEL_DIR / "forecast.joblib"
ANOMALY_BASELINE_PATH = MODEL_DIR / "anomaly_baselines.joblib"
FEATURES_PATH = DATA_DIR / "pjm_features.csv.gz"
WEATHER_CACHE_PATH = DATA_DIR / "weather_phl.csv.gz"
FEED_PATH = ROOT / "src" / "data" / "pjmFeed.json"


def load_dotenv() -> dict[str, str]:
    env: dict[str, str] = {}
    for path in (ROOT / ".env", ROOT / "src" / ".env"):
        if not path.exists():
            continue
        for raw in path.read_text().splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def groq_model_candidates() -> list[str]:
    env = {**os.environ, **load_dotenv()}
    configured = (env.get("OPENAI_MODEL") or env.get("LLM_MODEL") or "").strip()
    candidates = []
    for model in [configured, "openai/gpt-oss-120b", "llama-3.1-8b-instant"]:
        if model and model not in candidates:
            candidates.append(model)
    return candidates or ["openai/gpt-oss-120b"]


def groq_credentials() -> tuple[str, str, str]:
    env = {**os.environ, **load_dotenv()}
    key = (env.get("OPENAI_API_KEY") or env.get("GROQ_API_KEY") or "").strip()
    base = (env.get("OPENAI_BASE_URL") or "https://api.groq.com/openai/v1").rstrip("/")
    if key.startswith("gsk_") and "api.openai.com" in base:
        base = "https://api.groq.com/openai/v1"
    model = groq_model_candidates()[0]
    return key, base, model
