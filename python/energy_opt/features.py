from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from datetime import datetime

import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar

from energy_opt.config import (
    AS_OF,
    BILLING_DAYS,
    DATA_DIR,
    DEMAND_INR_PER_MW_MONTH,
    FEATURES_PATH,
    FEED_PATH,
    OFFPEAK_TARIFF_INR_PER_MWH,
    PEAK_END_HOUR,
    PEAK_START_HOUR,
    PEAK_TARIFF_INR_PER_MWH,
    PJM_DATA_DIR,
    SYSTEM_CSV,
    SYSTEM_ZONE,
    WEATHER_CACHE_PATH,
    WEATHER_LAT,
    WEATHER_LON,
    WEATHER_TZ,
    ZONE_FILES,
)
from energy_opt.utils import add_all_engineered_features, synthesize_weather

OPEN_METEO_ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"


def load_pjm_hourly(path=None) -> pd.DataFrame:
    csv_path = path or (PJM_DATA_DIR / SYSTEM_CSV)
    df = pd.read_csv(csv_path)
    out = df.rename(columns={df.columns[0]: "datetime", df.columns[1]: "mw"}).copy()
    out["datetime"] = pd.to_datetime(out["datetime"])
    out["mw"] = pd.to_numeric(out["mw"], errors="coerce")
    out = out.dropna(subset=["datetime", "mw"])
    return out.sort_values("datetime").drop_duplicates("datetime", keep="last").reset_index(drop=True)


def add_calendar_features(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out["hour"] = out["datetime"].dt.hour.astype(int)
    out["day_of_week"] = out["datetime"].dt.dayofweek.astype(int)
    out["is_weekend"] = (out["day_of_week"] >= 5).astype(int)
    cal = USFederalHolidayCalendar()
    holidays = pd.DatetimeIndex(cal.holidays(start=out["datetime"].min(), end=out["datetime"].max())).normalize()
    out["is_holiday"] = out["datetime"].dt.normalize().isin(holidays).astype(int)
    out["day_type"] = "weekday"
    out.loc[out["is_weekend"] == 1, "day_type"] = "weekend"
    out.loc[out["is_holiday"] == 1, "day_type"] = "holiday"
    return out


def add_lag_features(df: pd.DataFrame) -> pd.DataFrame:
    out = df.sort_values("datetime").copy()
    out["lag_1"] = out["mw"].shift(1)
    out["lag_24"] = out["mw"].shift(24)
    out["lag_168"] = out["mw"].shift(168)
    return out


def _fetch_open_meteo_chunk(start: datetime, end: datetime) -> pd.DataFrame:
    params = {
        "latitude": WEATHER_LAT,
        "longitude": WEATHER_LON,
        "start_date": start.strftime("%Y-%m-%d"),
        "end_date": end.strftime("%Y-%m-%d"),
        "hourly": "temperature_2m,relative_humidity_2m",
        "timezone": WEATHER_TZ,
    }
    url = f"{OPEN_METEO_ARCHIVE}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=60) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    hourly = payload.get("hourly") or {}
    return pd.DataFrame(
        {
            "datetime": pd.to_datetime(hourly.get("time") or []),
            "temperature_c": hourly.get("temperature_2m") or [],
            "humidity_pct": hourly.get("relative_humidity_2m") or [],
        }
    ).dropna(subset=["datetime"])


def fetch_weather(start: pd.Timestamp, end: pd.Timestamp) -> pd.DataFrame:
    cache = WEATHER_CACHE_PATH
    cache.parent.mkdir(parents=True, exist_ok=True)
    if cache.exists():
        cached = pd.read_csv(cache, parse_dates=["datetime"], compression="gzip")
        if not cached.empty and cached["datetime"].min() <= start and cached["datetime"].max() >= end:
            return cached[(cached["datetime"] >= start) & (cached["datetime"] <= end)].copy()

    chunks: list[pd.DataFrame] = []
    cursor = datetime(int(start.year), 1, 1)
    last = datetime(int(end.year), 12, 31)
    while cursor <= last:
        year_end = datetime(cursor.year, 12, 31)
        try:
            chunks.append(_fetch_open_meteo_chunk(cursor, year_end))
        except Exception as exc:  # noqa: BLE001
            print(f"Open-Meteo failed for {cursor.year}: {exc}")
        cursor = datetime(cursor.year + 1, 1, 1)
        time.sleep(0.15)

    if not chunks:
        return synthesize_weather(start, end)
    weather = pd.concat(chunks, ignore_index=True).sort_values("datetime").drop_duplicates("datetime", keep="last")
    synthetic = synthesize_weather(start, end)
    weather = synthetic.merge(weather, on="datetime", how="left", suffixes=("_synthetic", ""))
    weather["temperature_c"] = weather["temperature_c"].fillna(weather["temperature_c_synthetic"])
    weather["humidity_pct"] = weather["humidity_pct"].fillna(weather["humidity_pct_synthetic"])
    weather = weather[["datetime", "temperature_c", "humidity_pct"]]
    weather.to_csv(cache, index=False, compression="gzip")
    return weather[(weather["datetime"] >= start) & (weather["datetime"] <= end)].copy()


def join_weather(df: pd.DataFrame, weather: pd.DataFrame) -> pd.DataFrame:
    if weather.empty:
        out = df.copy()
        out["temperature_c"] = pd.NA
        out["humidity_pct"] = pd.NA
        return out
    left = df.copy()
    left["dt_hour"] = left["datetime"].dt.floor("h")
    right = weather.copy()
    right["dt_hour"] = right["datetime"].dt.floor("h")
    right = right.drop(columns=["datetime"]).drop_duplicates("dt_hour", keep="last")
    return left.merge(right, on="dt_hour", how="left").drop(columns=["dt_hour"])


def build_feature_frame(csv_path=None) -> pd.DataFrame:
    df = load_pjm_hourly(csv_path)
    df = add_calendar_features(df)
    df = add_lag_features(df)
    weather_start = max(df["datetime"].min(), pd.Timestamp("2015-01-01"))
    weather = fetch_weather(weather_start, df["datetime"].max())
    merged = join_weather(df, weather)
    return add_all_engineered_features(
        merged,
        peak_start_hour=PEAK_START_HOUR,
        peak_end_hour=PEAK_END_HOUR,
        peak_tariff_inr_per_mwh=PEAK_TARIFF_INR_PER_MWH,
        offpeak_tariff_inr_per_mwh=OFFPEAK_TARIFF_INR_PER_MWH,
    )


def load_zone_frame(zone_id: str) -> pd.DataFrame:
    fname, _ = ZONE_FILES[zone_id]
    return load_pjm_hourly(PJM_DATA_DIR / fname)


def _clock(ts: pd.Timestamp) -> str:
    return ts.strftime("%H:%M")


def _fmt(ts: pd.Timestamp) -> str:
    return ts.strftime("%Y-%m-%d %H:%M:%S")


def _in_peak(ts: pd.Timestamp) -> bool:
    hour = int(ts.hour)
    return False if hour == 0 else PEAK_START_HOUR <= hour <= PEAK_END_HOUR


def build_dashboard_feed(df: pd.DataFrame, as_of: str = AS_OF) -> dict:
    now = pd.Timestamp(as_of)
    day = now.normalize()
    last_week = now - pd.Timedelta(days=7)
    yesterday = now - pd.Timedelta(days=1)
    system = df.set_index("datetime").sort_index()
    hours = pd.date_range(day + pd.Timedelta(hours=1), day + pd.Timedelta(days=1), freq="h")

    ratios = []
    for ts in hours:
        if ts > now:
            break
        week_ts = ts - pd.Timedelta(days=7)
        if ts in system.index and week_ts in system.index and float(system.loc[week_ts, "mw"]):
            ratios.append(float(system.loc[ts, "mw"]) / float(system.loc[week_ts, "mw"]))
    bias = sum(ratios) / len(ratios) if ratios else 1.0

    forecast_rows = []
    for ts in hours:
        week_ts = ts - pd.Timedelta(days=7)
        naive = float(system.loc[week_ts, "mw"]) if week_ts in system.index else None
        actual = float(system.loc[ts, "mw"]) if ts in system.index else None
        temp = None
        if ts in system.index and pd.notna(system.loc[ts].get("temperature_c", pd.NA)):
            temp = round(float(system.loc[ts, "temperature_c"]), 1)
        if ts <= now:
            predicted = round(naive) if naive is not None else (round(actual) if actual else None)
            actual_out = round(actual) if actual is not None else None
        else:
            predicted = round(naive * bias) if naive is not None else None
            actual_out = None
        feat = {}
        if ts in system.index:
            row = system.loc[ts]
            feat = {
                "hour": int(row["hour"]) if pd.notna(row.get("hour")) else int(ts.hour),
                "day_of_week": int(row["day_of_week"]) if pd.notna(row.get("day_of_week")) else int(ts.dayofweek),
                "is_peak_hour": bool(row.get("is_peak_hour", 0)),
                "is_offpeak_hour": bool(row.get("is_offpeak_hour", 0)),
                "season": str(row.get("season", "")),
                "is_holiday": bool(row.get("is_holiday", 0)),
                "lag_1": None if pd.isna(row.get("lag_1")) else round(float(row["lag_1"])),
                "lag_24": None if pd.isna(row.get("lag_24")) else round(float(row["lag_24"])),
                "lag_168": None if pd.isna(row.get("lag_168")) else round(float(row["lag_168"])),
                "humidity_pct": None if pd.isna(row.get("humidity_pct", pd.NA)) else round(float(row["humidity_pct"]), 1),
                "price_inr_per_mwh": None if pd.isna(row.get("price_inr_per_mwh", pd.NA)) else round(float(row["price_inr_per_mwh"]), 2),
            }
        forecast_rows.append(
            {
                "time": _clock(ts),
                "timestamp": _fmt(ts),
                "actual": actual_out,
                "predicted": predicted,
                "temperatureC": temp,
                "features": feat,
            }
        )

    hist = system.loc[day - pd.Timedelta(days=14) : day - pd.Timedelta(hours=1), "mw"].dropna()
    p90 = float(hist.quantile(0.9)) if len(hist) else 0.0

    anomalies = []
    for zid, (_, name) in ZONE_FILES.items():
        zdf = load_zone_frame(zid).set_index("datetime")
        if now not in zdf.index or last_week not in zdf.index:
            continue
        actual = float(zdf.loc[now, "mw"])
        naive = float(zdf.loc[last_week, "mw"])
        if not naive:
            continue
        pct = (actual - naive) / naive * 100
        abs_pct = abs(pct)
        severity = "High" if abs_pct >= 25 else "Medium" if abs_pct >= 15 else "Low" if abs_pct >= 8 else None
        if not severity:
            continue
        sign = "+" if pct >= 0 else ""
        anomalies.append(
            {
                "id": zid.lower(),
                "time": f"{now.strftime('%Y-%m-%d')}, {_clock(now)}",
                "zone": name,
                "severity": severity,
                "detail": f"Hourly load {round(actual):,} MW vs {round(naive):,} MW the same hour last week ({sign}{pct:.1f}%).",
                "delta": f"{sign}{pct:.1f}%",
                "mw": round(actual),
                "predictedMw": round(naive),
            }
        )
    rank = {"High": 0, "Medium": 1, "Low": 2}
    anomalies.sort(key=lambda z: (rank[z["severity"]], -abs(float(z["delta"].strip("%+")))))

    week_hours = pd.date_range((day - pd.Timedelta(days=7)) + pd.Timedelta(hours=1), day, freq="h")

    def off_peak_share(stamps: pd.DatetimeIndex) -> float:
        off = total = 0.0
        for ts in stamps:
            if ts not in system.index:
                continue
            mw = float(system.loc[ts, "mw"])
            total += mw
            if not _in_peak(ts):
                off += mw
        return off / total if total else 0.0

    asof_row = system.loc[now] if now in system.index else None
    temp_now = None
    features_now = {}
    if asof_row is not None:
        if pd.notna(asof_row.get("temperature_c", pd.NA)):
            temp_now = round(float(asof_row["temperature_c"]), 1)
        features_now = {
            "hour": int(asof_row["hour"]),
            "day_of_week": int(asof_row["day_of_week"]),
            "is_weekend": bool(asof_row["is_weekend"]),
            "is_holiday": bool(asof_row["is_holiday"]),
            "is_peak_hour": bool(asof_row.get("is_peak_hour", 0)),
            "is_offpeak_hour": bool(asof_row.get("is_offpeak_hour", 0)),
            "season": str(asof_row.get("season", "")),
            "season_code": int(asof_row.get("season_code", 0)),
            "day_type": str(asof_row["day_type"]),
            "lag_1": None if pd.isna(asof_row["lag_1"]) else round(float(asof_row["lag_1"])),
            "lag_24": None if pd.isna(asof_row["lag_24"]) else round(float(asof_row["lag_24"])),
            "lag_168": None if pd.isna(asof_row["lag_168"]) else round(float(asof_row["lag_168"])),
            "temperature_c": temp_now,
            "humidity_pct": None if pd.isna(asof_row.get("humidity_pct", pd.NA)) else round(float(asof_row["humidity_pct"]), 1),
            "price_inr_per_mwh": None if pd.isna(asof_row.get("price_inr_per_mwh", pd.NA)) else round(float(asof_row["price_inr_per_mwh"]), 2),
        }

    yday = float(system.loc[yesterday, "mw"]) if yesterday in system.index else None
    week_same = float(system.loc[last_week, "mw"]) if last_week in system.index else None
    is_weekend = bool(asof_row["is_weekend"]) if asof_row is not None else now.dayofweek >= 5

    return {
        "source": "PJM Hourly Energy Consumption + Open-Meteo (Philadelphia)",
        "dataDir": str(PJM_DATA_DIR),
        "files": [fname for fname, _ in ZONE_FILES.values()] + ["NI_hourly.csv", "pjm_hourly_est.csv", "PJM_Load_hourly.csv"],
        "notes": {
            "NI": "Series ends 2010-01-02 — excluded from the 2018 replay window.",
            "PJM_Load": "Series ends 2001-01-02 — excluded from the 2018 replay window.",
            "weather": "Hourly temperature_2m + relative humidity from Open-Meteo; synthetic weather is generated when API data is unavailable.",
            "pricing": "Dynamic hourly tariff engineered from peak/off-peak policy, seasonality, and intraday demand shape.",
            "features": "hour, day_of_week, month, season, peak/off-peak flags, lag_1/24/168, temperature_c, humidity_pct, price_inr_per_mwh",
        },
        "asOf": _fmt(now),
        "systemId": SYSTEM_ZONE,
        "campus": "PJM East (PJME)",
        "unit": "MW",
        "dayType": str(asof_row["day_type"]) if asof_row is not None else ("weekend" if is_weekend else "weekday"),
        "zonesMonitored": len(ZONE_FILES),
        "now": _clock(now),
        "peakWindowStart": f"{PEAK_START_HOUR:02d}:00",
        "peakWindowEnd": f"{PEAK_END_HOUR:02d}:00",
        "priorPeriodUsage": round(yday) if yday is not None else None,
        "lastWeekSameHour": round(week_same) if week_same is not None else None,
        "priorOffPeakShare": round(off_peak_share(week_hours), 4),
        "tariffThreshold": round(p90),
        "forecastBiasVsLastWeek": round(bias, 4),
        "forecast": forecast_rows,
        "anomalies": anomalies,
        "features": features_now,
        "peakTariffInrPerMwh": PEAK_TARIFF_INR_PER_MWH,
        "offPeakTariffInrPerMwh": OFFPEAK_TARIFF_INR_PER_MWH,
        "demandChargeInrPerMwMonth": DEMAND_INR_PER_MW_MONTH,
        "billingDays": BILLING_DAYS,
        "gridKgCo2ePerKwh": 0.4,
        "temperatureC": temp_now,
    }


def save_features_and_feed(df: pd.DataFrame | None = None) -> pd.DataFrame:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    frame = df if df is not None else build_feature_frame()
    frame.to_csv(FEATURES_PATH, index=False, compression="gzip")
    feed = build_dashboard_feed(frame)
    FEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    FEED_PATH.write_text(json.dumps(feed, indent=2) + "\n")
    print(f"PJM_DATA_DIR={PJM_DATA_DIR}")
    print(f"Wrote {FEATURES_PATH} ({len(frame):,} rows)")
    print(f"Wrote {FEED_PATH} temperatureC={feed.get('temperatureC')}")
    return frame


def load_featured(path=FEATURES_PATH) -> pd.DataFrame:
    if not path.exists():
        return save_features_and_feed()
    frame = pd.read_csv(path, parse_dates=["datetime"], compression="gzip").sort_values("datetime").reset_index(drop=True)
    required = {"temperature_c", "humidity_pct", "price_inr_per_mwh", "is_peak_hour", "season_code"}
    if not required.issubset(set(frame.columns)):
        return save_features_and_feed()
    return frame
