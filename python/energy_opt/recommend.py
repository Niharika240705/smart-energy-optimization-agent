from __future__ import annotations

from typing import Any

import pandas as pd

from energy_opt.config import (
    AS_OF,
    CAMPUS_SHARE_OF_PJME,
    OFFPEAK_TARIFF_INR_PER_MWH,
    PEAK_END_HOUR,
    PEAK_START_HOUR,
    PEAK_TARIFF_INR_PER_MWH,
)
from energy_opt.anomaly import detect_anomaly
from energy_opt.features import load_featured
from energy_opt.forecast import forecast


def _inr(amount: float) -> int:
    return int(round(amount))


def _priority_from_savings(estimated_savings_inr: int) -> str:
    if estimated_savings_inr >= 100000:
        return "High"
    if estimated_savings_inr >= 30000:
        return "Medium"
    return "Low"


def _format_kwh(mw_impact: float) -> str:
    # Convert MW impact to a 1-hour equivalent energy estimate in kWh.
    energy_kwh = max(float(mw_impact), 0.0) * 1000.0
    return f"{energy_kwh:,.1f} kWh"


def _command_title(action: dict[str, Any]) -> str:
    mw_impact = abs(float(action.get("mw_impact") or 0.0))
    zone = str(action.get("zone") or "campus")
    kind = str(action.get("action") or "")

    if kind == "shift_non_critical_load":
        return f"Shift Non-Critical HVAC Load to Off-Peak (-{mw_impact:.1f} MW)"
    if kind == "precool_or_preheat_2h":
        if "pre-cool" in str(action.get("title") or "").lower():
            return f"Pre-Cool Buildings 2h Before Peak (-{mw_impact:.1f} MW)"
        return f"Pre-Heat Buildings 2h Before Peak (-{mw_impact:.1f} MW)"
    if kind == "bess_peak_discharge":
        return f"Dispatch BESS During Peak Tariff Window (-{mw_impact:.1f} MW)"
    if kind == "optimize_lighting_schedule":
        return f"Shed Non-Essential Lighting Load (-{mw_impact:.1f} MW)"
    if kind == "adjust_thermostats_peak":
        return f"Raise Thermostat Setpoints +1.5°C During Peak (-{mw_impact:.1f} MW)"
    if kind == "inspect_equipment":
        return f"Shed Non-Critical Load at {zone} (-{mw_impact:.1f} MW)"
    if kind == "hold_schedule":
        return "Hold Current Schedule (0.0 MW)"
    return f"Execute Load Optimization Command (-{mw_impact:.1f} MW)"


def _enforce_action_schema(action: dict[str, Any]) -> dict[str, Any]:
    title = _command_title(action)
    mw_impact = float(action.get("mw_impact") or 0.0)
    cost_savings_inr = _inr(float(action.get("estimated_savings_inr") or 0))
    action["estimated_savings_inr"] = cost_savings_inr
    action["title"] = title
    action["action_item"] = title
    action["estimated_energy_saved"] = _format_kwh(mw_impact)
    action["estimated_cost_savings"] = f"₹{cost_savings_inr:,}"
    action["priority"] = _priority_from_savings(cost_savings_inr)
    detail = str(action.get("detail") or "")
    action["detail"] = (
        f"{detail} Expected reduction {abs(mw_impact):.1f} MW; estimated savings ₹{cost_savings_inr:,}."
    ).strip()
    return action


def recommend(
    forecast_result: dict[str, Any] | None = None,
    anomaly_result: dict[str, Any] | None = None,
    as_of: str | None = None,
) -> dict[str, Any]:
    """Ranked operational actions from predicted peak + anomalies, with ₹ savings."""
    as_of = as_of or AS_OF
    fc = forecast_result or forecast(as_of=as_of, horizon_hours=10)
    an = anomaly_result or detect_anomaly(as_of=as_of, window_hours=24)

    actions: list[dict[str, Any]] = []
    peak = fc.get("peak") or {}
    peak_hour = int(str(peak.get("timestamp", "00:00")).split(" ")[-1][:2]) if peak else -1
    peak_mw = float(peak.get("predicted_mw") or 0)
    next_mw = float((fc.get("next_hour") or {}).get("predicted_mw") or 0)

    if peak and PEAK_START_HOUR <= peak_hour <= PEAK_END_HOUR:
        campus_peak = peak_mw * CAMPUS_SHARE_OF_PJME
        shiftable = max(campus_peak * 0.08, 0)
        savings = shiftable * PEAK_TARIFF_INR_PER_MWH
        actions.append(
            {
                "rank": 0,
                "action": "shift_non_critical_load",
                "title": "Shift non-critical load off the evening peak",
                "detail": (
                    f"Predicted peak {round(peak_mw):,} MW at {peak.get('timestamp')}. "
                    f"Move interruptible industrial load out of the {PEAK_START_HOUR:02d}:00–"
                    f"{PEAK_END_HOUR:02d}:00 window."
                ),
                "trigger": "predicted_peak",
                "mw_impact": round(shiftable, 1),
                "estimated_savings_inr": _inr(savings),
            }
        )
        temp_c = None
        try:
            feat = load_featured()
            now = pd.Timestamp(as_of)
            hit = feat.loc[feat["datetime"] == now]
            if not hit.empty and "temperature_c" in hit.columns and pd.notna(hit.iloc[0]["temperature_c"]):
                temp_c = float(hit.iloc[0]["temperature_c"])
        except Exception:  # noqa: BLE001
            temp_c = None
        cooling = temp_c is not None and temp_c >= 26
        verb = "Pre-cool" if cooling else "Pre-heat"
        precool = max(campus_peak * 0.04, 0)
        actions.append(
            {
                "rank": 0,
                "action": "precool_or_preheat_2h",
                "title": f"{verb} buildings 2 hours before peak",
                "detail": (
                    f"Start HVAC 2h before {peak.get('timestamp')} so the {PEAK_START_HOUR:02d}:00–"
                    f"{PEAK_END_HOUR:02d}:00 window is not the ramp"
                    + (f" (outdoor {temp_c:.1f}°C)." if temp_c is not None else ".")
                ),
                "trigger": "predicted_peak",
                "mw_impact": round(precool, 1),
                "estimated_savings_inr": _inr(precool * PEAK_TARIFF_INR_PER_MWH),
            }
        )

        # BESS Discharge
        bess_mw = max(campus_peak * 0.05, 0)
        bess_savings = bess_mw * (PEAK_TARIFF_INR_PER_MWH - OFFPEAK_TARIFF_INR_PER_MWH)
        actions.append(
            {
                "rank": 0,
                "action": "bess_peak_discharge",
                "title": "Discharge battery storage system (BESS)",
                "detail": (
                    "Discharge campus battery storage system during peak tariff hours to reduce "
                    "demand charges and avoid peak rates."
                ),
                "trigger": "predicted_peak",
                "mw_impact": round(bess_mw, 1),
                "estimated_savings_inr": _inr(bess_savings),
            }
        )

        # Optimize Lighting
        light_mw = max(campus_peak * 0.02, 0)
        light_savings = light_mw * PEAK_TARIFF_INR_PER_MWH
        actions.append(
            {
                "rank": 0,
                "action": "optimize_lighting_schedule",
                "title": "Reduce lighting in non-essential areas",
                "detail": (
                    f"Reduce common area, hallway, and parking lot lighting levels "
                    f"by 15% during the peak {PEAK_START_HOUR:02d}:00–{PEAK_END_HOUR:02d}:00 window."
                ),
                "trigger": "predicted_peak",
                "mw_impact": round(light_mw, 1),
                "estimated_savings_inr": _inr(light_savings),
            }
        )

        # Adjust Thermostats
        thermo_mw = max(campus_peak * 0.03, 0)
        thermo_savings = thermo_mw * PEAK_TARIFF_INR_PER_MWH
        actions.append(
            {
                "rank": 0,
                "action": "adjust_thermostats_peak",
                "title": "Adjust smart thermostat setpoints (+1.5°C)",
                "detail": (
                    "Set office thermostats to 24.5°C during the peak window to "
                    "shed non-critical heating/cooling load."
                ),
                "trigger": "predicted_peak",
                "mw_impact": round(thermo_mw, 1),
                "estimated_savings_inr": _inr(thermo_savings),
            }
        )

    inspect_by_zone: dict[str, dict[str, Any]] = {}
    for flag in an.get("flags") or []:
        excess = max(float(flag["mw"]) - float(flag["typical_mw"]), 0) * CAMPUS_SHARE_OF_PJME
        zones = flag.get("suspect_zones") or []
        zone_name = zones[0]["zone"] if zones else "PJM East"
        pct = zones[0].get("vs_last_week_pct") if zones else None
        savings = excess * PEAK_TARIFF_INR_PER_MWH
        prev = inspect_by_zone.get(zone_name)
        if prev and prev["estimated_savings_inr"] >= _inr(savings):
            continue
        inspect_by_zone[zone_name] = {
            "rank": 0,
            "action": "inspect_equipment",
            "title": f"Inspect {zone_name}",
            "detail": (
                f"{flag['timestamp']}: campus-scaled load {round(float(flag['mw']) * CAMPUS_SHARE_OF_PJME):,} MW "
                f"vs typical {round(float(flag['typical_mw']) * CAMPUS_SHARE_OF_PJME):,} MW "
                f"(z={flag['zscore']}, {flag['day_type']}). "
                f"Highest coincident zone move: {', '.join(z['zone'] for z in zones[:3]) or zone_name}"
                + (f" ({pct:+.1f}% vs last week)." if isinstance(pct, (int, float)) else ".")
            ),
            "trigger": "anomaly",
            "zone": zone_name,
            "mw_impact": round(excess, 1),
            "estimated_savings_inr": _inr(savings),
        }
    actions.extend(inspect_by_zone.values())

    if not actions and next_mw:
        actions.append(
            {
                "rank": 0,
                "action": "hold_schedule",
                "title": "Hold current schedule",
                "detail": f"Next-hour forecast {round(next_mw):,} MW is not an evening-peak or anomaly event.",
                "trigger": "none",
                "mw_impact": 0,
                "estimated_savings_inr": 0,
            }
        )

    actions.sort(key=lambda a: (-a["estimated_savings_inr"], a["title"]))
    for i, action in enumerate(actions, start=1):
        action["rank"] = i
        _enforce_action_schema(action)

    return {
        "as_of": as_of,
        "actions": actions,
        "total_estimated_savings_inr": _inr(sum(a["estimated_savings_inr"] for a in actions)),
        "forecast_peak": peak,
        "anomaly_count": an.get("count", 0),
    }
