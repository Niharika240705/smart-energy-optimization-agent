"""Streamlit demo: actual vs LightGBM forecast, anomalies, recommendations, agent trace."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

import pandas as pd
import streamlit as st

from energy_opt.agent import run_energy_agent
from energy_opt.anomaly import detect_anomaly
from energy_opt.config import AS_OF, PJM_DATA_DIR
from energy_opt.features import load_featured
from energy_opt.forecast import forecast
from energy_opt.recommend import recommend

st.set_page_config(page_title="PJM Energy Agent", layout="wide")
st.title("PJM energy optimization agent")
st.caption(
    f"Replay clock 2018-01-01 14:00 · PJME hourly MW · LightGBM + hour/day-type anomalies · data {PJM_DATA_DIR}"
)

as_of = st.sidebar.text_input("as_of", AS_OF)
question = st.sidebar.text_area(
    "Ask the agent",
    "What is the peak tonight, are there anomalies, and what should we do?",
)
run_clicked = st.sidebar.button("Run agent", type="primary")


@st.cache_data(show_spinner=False)
def _load_df():
    return load_featured()


df = _load_df()
now = pd.Timestamp(as_of)
window = df[(df["datetime"] >= now - pd.Timedelta(hours=24)) & (df["datetime"] <= now + pd.Timedelta(hours=12))]

fc = forecast(as_of=as_of, horizon_hours=12)
an = detect_anomaly(as_of=as_of, window_hours=24)
rec = recommend(forecast_result=fc, anomaly_result=an, as_of=as_of)

fc_df = pd.DataFrame(fc["horizon"])
fc_df["datetime"] = pd.to_datetime(fc_df["timestamp"])
chart = window[["datetime", "mw"]].rename(columns={"mw": "actual_mw"}).copy()
merged = pd.merge(chart, fc_df[["datetime", "predicted_mw"]], on="datetime", how="outer").sort_values("datetime")
flags = an.get("flags") or []
flag_df = pd.DataFrame(flags)
if not flag_df.empty:
    flag_df["datetime"] = pd.to_datetime(flag_df["timestamp"])

c1, c2, c3 = st.columns(3)
c1.metric("Next hour", f"{fc['next_hour']['predicted_mw']:,.0f} MW")
c2.metric("Predicted peak", f"{fc['peak']['predicted_mw']:,.0f} MW", fc["peak"]["timestamp"][-8:])
c3.metric("Anomalies (24h)", str(an["count"]))

st.subheader("Actual vs forecast")
try:
    import altair as alt

    long = merged.melt("datetime", value_vars=["actual_mw", "predicted_mw"], var_name="series", value_name="mw")
    lines = (
        alt.Chart(long)
        .mark_line()
        .encode(
            x=alt.X("datetime:T", title="Time"),
            y=alt.Y("mw:Q", title="MW"),
            color=alt.Color("series:N", scale=alt.Scale(range=["#1f77b4", "#2ca02c"])),
        )
    )
    layers = [lines]
    if not flag_df.empty:
        layers.append(
            alt.Chart(flag_df)
            .mark_point(color="red", size=90, filled=True)
            .encode(x="datetime:T", y=alt.Y("mw:Q"), tooltip=["timestamp", "mw", "zscore", "day_type"])
        )
    st.altair_chart(alt.layer(*layers).resolve_scale(y="shared").properties(height=320), use_container_width=True)
except Exception:  # noqa: BLE001
    st.line_chart(merged.set_index("datetime")[["actual_mw", "predicted_mw"]])

if not flag_df.empty:
    st.caption("Red markers = hours ≥ ~2.75 σ from the hour-of-day × day-type baseline.")
    st.dataframe(
        flag_df[["timestamp", "mw", "typical_mw", "zscore", "day_type", "direction"]],
        hide_index=True,
        use_container_width=True,
    )

st.subheader("Recommended actions")
for action in rec.get("actions") or []:
    with st.container(border=True):
        st.markdown(
            f"**{action['rank']}. {action['title']}** — estimated **₹{action['estimated_savings_inr']:,}** "
            f"({action['mw_impact']} MW)"
        )
        st.write(action["detail"])

st.subheader("Agent tool trace")
trace_box = st.empty()
if run_clicked:
    lines: list[str] = []

    def on_event(event: dict) -> None:
        kind = event.get("type")
        if kind == "tool_call":
            lines.append(f"→ tool `{event.get('name')}` {json.dumps(event.get('arguments') or {})}")
        elif kind == "tool_result":
            result = event.get("result") or {}
            preview = {k: result[k] for k in list(result)[:4]}
            lines.append(f"← `{event.get('name')}` {json.dumps(preview, default=str)[:400]}")
        elif kind == "assistant":
            lines.append(f"\n**Agent:** {event.get('text')}")
        elif kind in {"model", "note", "error"}:
            lines.append(f"*{event.get('text')}*")
        trace_box.markdown("\n\n".join(lines))

    out = run_energy_agent(question, as_of=as_of, on_event=on_event)
    st.success(out.get("source", "done"))
    st.markdown(out.get("summary") or "")
else:
    st.info("Click **Run agent** in the sidebar to stream Groq tool calls (forecast → anomaly → recommend).")
