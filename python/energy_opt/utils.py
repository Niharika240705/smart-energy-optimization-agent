from __future__ import annotations

import numpy as np
import pandas as pd


def season_from_month(month: int) -> str:
    if month in (12, 1, 2):
        return "winter"
    if month in (3, 4, 5):
        return "spring"
    if month in (6, 7, 8):
        return "summer"
    return "autumn"


def season_code(month: int) -> int:
    name = season_from_month(month)
    return {"winter": 0, "spring": 1, "summer": 2, "autumn": 3}[name]


def add_time_pattern_features(df: pd.DataFrame, peak_start_hour: int, peak_end_hour: int) -> pd.DataFrame:
    out = df.copy()
    dt = out["datetime"]
    out["hour"] = dt.dt.hour.astype(int)
    out["day_of_week"] = dt.dt.dayofweek.astype(int)
    out["month"] = dt.dt.month.astype(int)
    out["week_of_year"] = dt.dt.isocalendar().week.astype(int)
    out["hour_sin"] = np.sin(2 * np.pi * out["hour"] / 24.0)
    out["hour_cos"] = np.cos(2 * np.pi * out["hour"] / 24.0)
    out["is_peak_hour"] = out["hour"].between(peak_start_hour, peak_end_hour).astype(int)
    out["is_offpeak_hour"] = (1 - out["is_peak_hour"]).astype(int)
    out["season"] = out["month"].map(season_from_month)
    out["season_code"] = out["month"].map(season_code).astype(int)
    return out


def synthesize_weather(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    hours = pd.date_range(start.floor("h"), end.floor("h"), freq="h")
    frame = pd.DataFrame({"datetime": hours})
    doy = frame["datetime"].dt.dayofyear.astype(float)
    hour = frame["datetime"].dt.hour.astype(float)

    annual = 11.0 * np.sin(2 * np.pi * (doy - 170.0) / 365.25)
    diurnal = 5.0 * np.sin(2 * np.pi * (hour - 14.0) / 24.0)
    temperature_c = 14.0 + annual + diurnal
    humidity = 62.0 - 0.75 * (temperature_c - 16.0) + 12.0 * np.sin(2 * np.pi * (hour + 3.0) / 24.0)

    frame["temperature_c"] = np.clip(temperature_c, -10.0, 40.0).round(1)
    frame["humidity_pct"] = np.clip(humidity, 20.0, 95.0).round(1)
    return frame


def ensure_weather_columns(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    if "temperature_c" not in out.columns:
        out["temperature_c"] = pd.NA
    if "humidity_pct" not in out.columns:
        out["humidity_pct"] = pd.NA

    missing_weather = out["temperature_c"].isna() | out["humidity_pct"].isna()
    if missing_weather.any():
        synthetic = synthesize_weather(out["datetime"].min(), out["datetime"].max()).set_index("datetime")
        idx = out.loc[missing_weather, "datetime"]
        out.loc[missing_weather, "temperature_c"] = synthetic.reindex(idx)["temperature_c"].to_numpy()
        out.loc[missing_weather, "humidity_pct"] = synthetic.reindex(idx)["humidity_pct"].to_numpy()

    out["temperature_c"] = pd.to_numeric(out["temperature_c"], errors="coerce")
    out["humidity_pct"] = pd.to_numeric(out["humidity_pct"], errors="coerce")
    return out


def add_dynamic_pricing_features(
    df: pd.DataFrame,
    peak_tariff_inr_per_mwh: float,
    offpeak_tariff_inr_per_mwh: float,
) -> pd.DataFrame:
    out = df.copy()
    span = max(peak_tariff_inr_per_mwh - offpeak_tariff_inr_per_mwh, 1.0)

    is_peak = out.get("is_peak_hour", 0).astype(float)
    is_weekend = out.get("is_weekend", 0).astype(float)
    season_boost = out.get("season_code", 0).astype(float).map({0.0: 0.05, 1.0: 0.08, 2.0: 0.22, 3.0: 0.1})
    hour_wave = 0.08 * np.sin(2 * np.pi * out["hour"] / 24.0)

    premium = (0.25 + 0.55 * is_peak + season_boost + hour_wave - 0.05 * is_weekend).clip(0.05, 1.2)
    out["price_inr_per_mwh"] = (offpeak_tariff_inr_per_mwh + span * premium).round(2)
    return out


def add_all_engineered_features(
    df: pd.DataFrame,
    peak_start_hour: int,
    peak_end_hour: int,
    peak_tariff_inr_per_mwh: float,
    offpeak_tariff_inr_per_mwh: float,
) -> pd.DataFrame:
    out = add_time_pattern_features(df, peak_start_hour=peak_start_hour, peak_end_hour=peak_end_hour)
    out = ensure_weather_columns(out)
    out = add_dynamic_pricing_features(
        out,
        peak_tariff_inr_per_mwh=peak_tariff_inr_per_mwh,
        offpeak_tariff_inr_per_mwh=offpeak_tariff_inr_per_mwh,
    )
    return out
