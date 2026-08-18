from __future__ import annotations

from typing import Any

import joblib
import numpy as np
import pandas as pd

from energy_opt.config import ANOMALY_BASELINE_PATH, ANOMALY_ZSCORE, AS_OF, MODEL_DIR, PEAK_END_HOUR, PEAK_START_HOUR, ZONE_FILES
from energy_opt.features import load_featured, load_zone_frame
from energy_opt.utils import season_code

_ZONE_CACHE: dict[str, pd.DataFrame] = {}


def _zone_index(zone_id: str) -> pd.DataFrame:
    if zone_id not in _ZONE_CACHE:
        _ZONE_CACHE[zone_id] = load_zone_frame(zone_id).set_index("datetime")
    return _ZONE_CACHE[zone_id]


def _day_type_series(df: pd.DataFrame) -> pd.Series:
    if "day_type" in df.columns:
        return df["day_type"].astype(str)
    weekend = df["datetime"].dt.dayofweek >= 5
    holiday = df["is_holiday"] == 1 if "is_holiday" in df.columns else False
    out = pd.Series("weekday", index=df.index)
    out = out.mask(weekend, "weekend")
    out = out.mask(holiday, "holiday")
    return out


def _temp_band(series: pd.Series) -> pd.Series:
    bins = [-100, 0, 10, 20, 30, 100]
    labels = [0, 1, 2, 3, 4]
    return pd.cut(series, bins=bins, labels=labels, include_lowest=True).astype("float").fillna(2).astype(int)


def fit_anomaly_baselines(df: pd.DataFrame | None = None) -> pd.DataFrame:
    """Mean/std of MW by hour-of-day and day-type. Persist for fast scoring."""
    frame = df if df is not None else load_featured()
    work = frame.dropna(subset=["mw"]).copy()
    work["hour"] = work["datetime"].dt.hour if "hour" not in work.columns else work["hour"]
    work["day_type"] = _day_type_series(work)
    if "month" not in work.columns:
        work["month"] = work["datetime"].dt.month.astype(int)
    if "season_code" not in work.columns:
        work["season_code"] = work["month"].map(season_code).astype(int)
    if "is_peak_hour" not in work.columns:
        work["is_peak_hour"] = work["hour"].between(PEAK_START_HOUR, PEAK_END_HOUR).astype(int)
    if "temperature_c" not in work.columns:
        work["temperature_c"] = np.nan
    work["temp_band"] = _temp_band(pd.to_numeric(work["temperature_c"], errors="coerce"))

    grouped = (
        work.groupby(["hour", "day_type", "season_code", "is_peak_hour", "temp_band"], as_index=False)["mw"]
        .agg(typical_mw="mean", std_mw="std", n="count")
        .fillna({"std_mw": 0.0})
    )
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(grouped, ANOMALY_BASELINE_PATH)
    return grouped


def load_baselines() -> pd.DataFrame:
    if not ANOMALY_BASELINE_PATH.exists():
        return fit_anomaly_baselines()
    try:
        return joblib.load(ANOMALY_BASELINE_PATH)
    except Exception:  # noqa: BLE001
        return fit_anomaly_baselines()


def detect_anomaly(
    df: pd.DataFrame | None = None,
    as_of: str | None = None,
    window_hours: int = 48,
    z_thresh: float = ANOMALY_ZSCORE,
) -> dict[str, Any]:
    """Flag hours whose load is ~2.75+ std from the hour/day-type baseline."""
    frame = df if df is not None else load_featured()
    now = pd.Timestamp(as_of or AS_OF)
    start = now - pd.Timedelta(hours=int(window_hours) - 1)
    window = frame[(frame["datetime"] >= start) & (frame["datetime"] <= now)].copy()
    if window.empty:
        return {"as_of": str(now), "flags": [], "count": 0}

    window["hour"] = window["datetime"].dt.hour if "hour" not in window.columns else window["hour"]
    window["day_type"] = _day_type_series(window)
    if "month" not in window.columns:
        window["month"] = window["datetime"].dt.month.astype(int)
    if "season_code" not in window.columns:
        window["season_code"] = window["month"].map(season_code).astype(int)
    if "is_peak_hour" not in window.columns:
        window["is_peak_hour"] = window["hour"].between(PEAK_START_HOUR, PEAK_END_HOUR).astype(int)
    if "temperature_c" not in window.columns:
        window["temperature_c"] = np.nan
    window["temp_band"] = _temp_band(pd.to_numeric(window["temperature_c"], errors="coerce"))

    baselines = load_baselines()
    detailed_keys = ["hour", "day_type", "season_code", "is_peak_hour", "temp_band"]
    scored = window.merge(baselines, on=detailed_keys, how="left")
    fallback = baselines.groupby(["hour", "day_type"], as_index=False).agg(
        fb_typical_mw=("typical_mw", "mean"),
        fb_std_mw=("std_mw", "mean"),
    )
    scored = scored.merge(fallback, on=["hour", "day_type"], how="left")
    scored["typical_mw"] = scored["typical_mw"].fillna(scored["fb_typical_mw"])
    scored["std_mw"] = scored["std_mw"].fillna(scored["fb_std_mw"])
    std = scored["std_mw"].replace(0, np.nan)
    scored["zscore"] = (scored["mw"] - scored["typical_mw"]) / std
    scored["zscore"] = scored["zscore"].replace([np.inf, -np.inf], np.nan).fillna(0.0)
    flagged = scored[scored["zscore"].abs() >= z_thresh].copy()

    flags: list[dict[str, Any]] = []
    for _, row in flagged.iterrows():
        ts = pd.Timestamp(row["datetime"])
        zone_hits = []
        week = ts - pd.Timedelta(days=7)
        for zid, (_, name) in ZONE_FILES.items():
            if zid == "PJME":
                continue
            zdf = _zone_index(zid)
            if ts not in zdf.index:
                continue
            mw = float(zdf.loc[ts, "mw"])
            typical = float(zdf.loc[week, "mw"]) if week in zdf.index else mw
            pct = ((mw - typical) / typical * 100) if typical else 0.0
            zone_hits.append(
                {
                    "zone": name,
                    "mw": round(mw),
                    "vs_last_week_pct": round(pct, 1),
                }
            )
        zone_hits.sort(key=lambda z: -abs(z["vs_last_week_pct"]))
        flags.append(
            {
                "timestamp": ts.strftime("%Y-%m-%d %H:%M:%S"),
                "mw": round(float(row["mw"])),
                "typical_mw": round(float(row["typical_mw"])),
                "zscore": round(float(row["zscore"]), 2),
                "day_type": str(row["day_type"]),
                "hour": int(row["hour"]),
                "season_code": int(row.get("season_code", 0)),
                "is_peak_hour": int(row.get("is_peak_hour", 0)),
                "temperature_c": None if pd.isna(row.get("temperature_c", np.nan)) else round(float(row["temperature_c"]), 1),
                "humidity_pct": None if pd.isna(row.get("humidity_pct", np.nan)) else round(float(row["humidity_pct"]), 1),
                "price_inr_per_mwh": None if pd.isna(row.get("price_inr_per_mwh", np.nan)) else round(float(row["price_inr_per_mwh"]), 2),
                "direction": "high" if row["zscore"] > 0 else "low",
                "suspect_zones": zone_hits[:3],
            }
        )

    latest = flags[-1] if flags else None
    return {
        "as_of": now.strftime("%Y-%m-%d %H:%M:%S"),
        "window_hours": window_hours,
        "z_thresh": z_thresh,
        "count": len(flags),
        "latest": latest,
        "flags": flags,
    }
