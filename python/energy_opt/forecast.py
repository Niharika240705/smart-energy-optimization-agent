from __future__ import annotations

from typing import Any

import joblib
import numpy as np
import pandas as pd

from energy_opt.config import AS_OF, FEATURE_COLUMNS, FORECAST_MODEL_PATH, MODEL_DIR
from energy_opt.features import load_featured

try:
    import lightgbm as lgb

    _HAS_LGB = True
except ImportError:  # pragma: no cover
    lgb = None
    _HAS_LGB = False


def _usable_columns(df: pd.DataFrame) -> list[str]:
    cols = [c for c in FEATURE_COLUMNS if c in df.columns]
    if "temperature_c" in cols and df["temperature_c"].isna().all():
        cols = [c for c in cols if c != "temperature_c"]
    return cols


def train_forecast_model(df: pd.DataFrame | None = None, cutoff: str = "2017-12-01") -> dict[str, Any]:
    frame = df if df is not None else load_featured()
    cols = _usable_columns(frame)
    work = frame.dropna(subset=cols + ["mw"]).copy()
    split = pd.Timestamp(cutoff)
    train = work[work["datetime"] < split]
    valid = work[(work["datetime"] >= split) & (work["datetime"] < pd.Timestamp("2018-01-02"))]
    if train.empty:
        raise ValueError("Not enough rows to train the forecast model.")

    if _HAS_LGB:
        model = lgb.LGBMRegressor(
            n_estimators=400,
            learning_rate=0.05,
            num_leaves=63,
            subsample=0.8,
            colsample_bytree=0.8,
            min_child_samples=40,
            random_state=42,
            verbose=-1,
        )
        if not valid.empty:
            try:
                model.fit(train[cols], train["mw"], eval_X=valid[cols], eval_y=valid["mw"])
            except TypeError:
                model.fit(train[cols], train["mw"], eval_set=[(valid[cols], valid["mw"])])
        else:
            model.fit(train[cols], train["mw"])
        backend = "lightgbm"
    else:
        from sklearn.ensemble import GradientBoostingRegressor

        model = GradientBoostingRegressor(random_state=42, max_depth=3, n_estimators=200)
        model.fit(train[cols], train["mw"])
        backend = "sklearn"

    def mae(part: pd.DataFrame) -> float | None:
        if part.empty:
            return None
        pred = model.predict(part[cols])
        return float(np.mean(np.abs(pred - part["mw"])))

    bundle = {
        "model": model,
        "columns": cols,
        "backend": backend,
        "cutoff": cutoff,
        "train_mae": mae(train.tail(24 * 30)),
        "valid_mae": mae(valid),
    }
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, FORECAST_MODEL_PATH)
    return {k: v for k, v in bundle.items() if k != "model"} | {"path": str(FORECAST_MODEL_PATH)}


def load_forecast_model() -> dict[str, Any]:
    if not FORECAST_MODEL_PATH.exists():
        train_forecast_model()
    return joblib.load(FORECAST_MODEL_PATH)


def _next_row(history: pd.DataFrame, ts: pd.Timestamp, pred_mw: float | None = None) -> pd.Series:
    cal = history.set_index("datetime")
    hour = int(ts.hour)
    dow = int(ts.dayofweek)
    is_holiday = 0
    prev = ts - pd.Timedelta(hours=1)
    if ts in cal.index and "is_holiday" in cal.columns:
        is_holiday = int(cal.loc[ts, "is_holiday"])
    elif prev in cal.index and "is_holiday" in cal.columns and ts.normalize() == prev.normalize():
        is_holiday = int(cal.loc[prev, "is_holiday"])

    def lag_at(offset_hours: int) -> float:
        key = ts - pd.Timedelta(hours=offset_hours)
        if key in cal.index:
            return float(cal.loc[key, "mw"])
        return float("nan")

    lag_1 = lag_at(1)
    if pred_mw is not None and (prev not in cal.index or pd.isna(lag_1)):
        lag_1 = pred_mw

    temp = float("nan")
    if ts in cal.index and pd.notna(cal.loc[ts].get("temperature_c", pd.NA)):
        temp = float(cal.loc[ts, "temperature_c"])
    elif prev in cal.index and pd.notna(cal.loc[prev].get("temperature_c", pd.NA)):
        temp = float(cal.loc[prev, "temperature_c"])

    return pd.Series(
        {
            "datetime": ts,
            "hour": hour,
            "day_of_week": dow,
            "is_weekend": int(dow >= 5),
            "is_holiday": is_holiday,
            "lag_1": lag_1,
            "lag_24": lag_at(24),
            "lag_168": lag_at(168),
            "temperature_c": temp,
        }
    )


def forecast(df: pd.DataFrame | None = None, as_of: str | None = None, horizon_hours: int = 24) -> dict[str, Any]:
    """Predict next-hour (and optional horizon) PJME load. Agent tool entry point."""
    bundle = load_forecast_model()
    model = bundle["model"]
    cols = bundle["columns"]
    frame = (df if df is not None else load_featured()).sort_values("datetime").reset_index(drop=True)
    now = pd.Timestamp(as_of or AS_OF)
    history = frame[frame["datetime"] <= now].copy()
    if history.empty:
        raise ValueError(f"No history at or before {now}")

    indexed = frame.set_index("datetime")
    horizon: list[dict[str, Any]] = []
    cursor_hist = history.copy()
    last_pred = None
    for step in range(1, int(horizon_hours) + 1):
        ts = now + pd.Timedelta(hours=step)
        feat = _next_row(cursor_hist, ts, pred_mw=last_pred)
        x = pd.DataFrame([feat])
        for c in cols:
            if c not in x.columns:
                x[c] = np.nan
        pred = float(model.predict(x[cols])[0])
        last_pred = pred
        actual = None
        if ts in indexed.index:
            actual_val = indexed.loc[ts, "mw"]
            actual = None if pd.isna(actual_val) else round(float(actual_val))
        horizon.append(
            {
                "timestamp": ts.strftime("%Y-%m-%d %H:%M:%S"),
                "hour": int(ts.hour),
                "predicted_mw": round(pred, 1),
                "actual_mw": actual,
            }
        )
        cursor_hist = pd.concat(
            [
                cursor_hist,
                pd.DataFrame(
                    [
                        {
                            "datetime": ts,
                            "mw": pred,
                            "temperature_c": feat["temperature_c"],
                            "is_holiday": feat["is_holiday"],
                        }
                    ]
                ),
            ],
            ignore_index=True,
        )

    return {
        "as_of": now.strftime("%Y-%m-%d %H:%M:%S"),
        "next_hour": horizon[0],
        "horizon_hours": horizon_hours,
        "peak": max(horizon, key=lambda r: r["predicted_mw"]),
        "backend": bundle.get("backend"),
        "valid_mae_mw": bundle.get("valid_mae"),
        "horizon": horizon,
    }
