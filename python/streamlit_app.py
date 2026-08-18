"""Streamlit demo: actual vs LightGBM forecast, anomalies, recommendations, agent trace."""
from __future__ import annotations

import json
import sys
import time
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

# Custom CSS Injection to match the React/Vite dashboard style
st.markdown(
    """
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

    /* Global styles */
    .stApp, [data-testid="stAppViewContainer"], [data-testid="stMain"] {
        font-family: 'Inter', ui-sans-serif, system-ui, sans-serif !important;
        color: #1f3a52 !important;
        background-color: #f8fafc !important;
    }
    
    /* Headings */
    h1, h2, h3, h4, h5, h6 {
        font-family: 'Inter', sans-serif !important;
        color: #0b1a2b !important;
        letter-spacing: -0.025em !important;
    }
    h1 {
        font-size: 2.25rem !important;
        font-weight: 800 !important;
        margin-bottom: 0.5rem !important;
    }
    /* Banner headings should remain white */
    div[style*="linear-gradient"] h1,
    div[style*="06213f"] h1 {
        color: #ffffff !important;
    }
    
    /* Metrics section */
    div[data-testid="stMetric"] {
        background-color: #ffffff !important;
        border: 1px solid #e2e8f0 !important;
        border-radius: 0.75rem !important;
        padding: 1.25rem 1.5rem !important;
        box-shadow: 0 1px 3px 0 rgba(11, 26, 43, 0.05) !important;
        margin-bottom: 0.5rem !important;
    }
    div[data-testid="stMetricLabel"] > div {
        font-size: 0.875rem !important;
        font-weight: 500 !important;
        color: #5b7288 !important;
    }
    div[data-testid="stMetricValue"] > div {
        font-size: 1.875rem !important;
        font-weight: 700 !important;
        color: #0b1a2b !important;
        letter-spacing: -0.025em !important;
        margin-top: 0.25rem !important;
    }
    div[data-testid="stMetricDelta"] > div {
        font-size: 0.875rem !important;
        font-weight: 600 !important;
        color: #12a8a0 !important;
    }
    
    /* Sidebar styling */
    [data-testid="stSidebar"],
    [data-testid="stSidebar"] > div,
    [data-testid="stSidebar"] [data-testid="stSidebarUserContent"],
    [data-testid="stSidebar"] section,
    [data-testid="stSidebar"] .stVerticalBlock {
        background-color: #ffffff !important;
        border-right: 1px solid #e2e8f0 !important;
    }
    
    /* EXPLICIT DARK COLOR RULES FOR ALL SIDEBAR TEXT TO PREVENT INVISIBLE TEXT */
    [data-testid="stSidebar"] label,
    [data-testid="stSidebar"] p,
    [data-testid="stSidebar"] span,
    [data-testid="stSidebar"] h1,
    [data-testid="stSidebar"] h2,
    [data-testid="stSidebar"] h3,
    [data-testid="stSidebar"] h4,
    [data-testid="stSidebar"] div,
    [data-testid="stSidebar"] small {
        color: #1f3a52 !important;
    }
    [data-testid="stSidebar"] strong {
        color: #0b1a2b !important;
    }
    [data-testid="stSidebar"] input,
    [data-testid="stSidebar"] textarea,
    [data-testid="stSidebar"] select,
    [data-testid="stSidebar"] [data-baseweb="select"] div {
        color: #0b1a2b !important;
        background-color: #ffffff !important;
    }
    
    /* Button styling */
    button[data-testid="stBaseButton-primary"] {
        background-color: #1d6ff2 !important;
        color: #ffffff !important;
        border-radius: 0.5rem !important;
        border: none !important;
        font-weight: 600 !important;
        padding: 0.5rem 1.25rem !important;
        transition: all 0.2s cubic-bezier(0.23, 1, 0.32, 1) !important;
        box-shadow: 0 4px 6px -1px rgba(29, 111, 242, 0.15), 0 2px 4px -1px rgba(29, 111, 242, 0.08) !important;
        width: 100% !important;
    }
    button[data-testid="stBaseButton-primary"]:hover {
        background-color: #1557c2 !important;
        box-shadow: 0 10px 15px -3px rgba(29, 111, 242, 0.25), 0 4px 6px -2px rgba(29, 111, 242, 0.08) !important;
        transform: translateY(-1px) !important;
    }
    button[data-testid="stBaseButton-primary"]:active {
        transform: translateY(0px) !important;
    }
    
    /* Secondary buttons if any */
    button[data-testid="stBaseButton-secondary"] {
        background-color: #ffffff !important;
        color: #1f3a52 !important;
        border: 1px solid #e2e8f0 !important;
        border-radius: 0.5rem !important;
        font-weight: 500 !important;
        transition: all 0.2s cubic-bezier(0.23, 1, 0.32, 1) !important;
    }
    button[data-testid="stBaseButton-secondary"]:hover {
        border-color: #93a5b6 !important;
        color: #0b1a2b !important;
        background-color: #f8fafc !important;
    }

    /* Container for recommended actions */
    div[data-testid="stVerticalBlockBorderWrapper"] {
        border: 1px solid #e2e8f0 !important;
        border-radius: 0.75rem !important;
        background-color: #ffffff !important;
        box-shadow: 0 1px 3px 0 rgba(11, 26, 43, 0.05) !important;
        padding: 1.25rem !important;
        margin-bottom: 0.75rem !important;
        transition: border-color 0.15s cubic-bezier(0.23, 1, 0.32, 1) !important;
    }
    div[data-testid="stVerticalBlockBorderWrapper"]:hover {
        border-color: #93a5b6 !important;
    }

    /* Input inputs styling */
    div[data-testid="stTextInput"] input, div[data-testid="stTextArea"] textarea {
        border: 1px solid #e2e8f0 !important;
        border-radius: 0.5rem !important;
        color: #0b1a2b !important;
        background-color: #ffffff !important;
    }
    div[data-testid="stTextInput"] input:focus, div[data-testid="stTextArea"] textarea:focus {
        border-color: #1d6ff2 !important;
        box-shadow: 0 0 0 2px rgba(29, 111, 242, 0.15) !important;
    }
    
    /* Streamlit success and info alerts styling */
    div[data-testid="stNotification"] {
        border-radius: 0.5rem !important;
        border: 1px solid #e2e8f0 !important;
        font-size: 0.875rem !important;
        background-color: #ffffff !important;
        color: #1f3a52 !important;
    }
    div[data-testid="stNotification"] p,
    div[data-testid="stNotification"] span,
    div[data-testid="stNotification"] div,
    div[data-testid="stNotification"] [data-testid="stMarkdownContainer"] p {
        color: #1f3a52 !important;
    }
    div[data-testid="stNotification"] div[class*="success"] {
        background-color: #ecfdf5 !important;
        border-color: #d1fae5 !important;
        color: #18b26b !important;
    }
    div[data-testid="stNotification"] div[class*="info"] {
        background-color: #eff6ff !important;
        border-color: #dbeafe !important;
        color: #1d6ff2 !important;
    }
    
    /* Dataframe styling wrapper */
    div[data-testid="stDataFrame"] {
        border: 1px solid #e2e8f0 !important;
        border-radius: 0.5rem !important;
        overflow: hidden !important;
        background-color: #ffffff !important;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

# Styled HeroSection banner matching React dashboard
st.markdown(
    f"""
    <div class="hero-banner" style="background: linear-gradient(135deg, #06213f, #0b3b57, #0d5f4a); padding: 2.25rem; border-radius: 1rem; color: white; margin-bottom: 2rem; box-shadow: 0 10px 25px -5px rgba(6,33,63,0.3); font-family: 'Inter', sans-serif;">
        <span style="display: inline-flex; align-items: center; gap: 0.5rem; border-radius: 9999px; background-color: rgba(255,255,255,0.1); padding: 0.25rem 0.75rem; font-size: 0.75rem; font-weight: 500; color: #a7f3d0; border: 1px solid rgba(255,255,255,0.15);">
            <span style="height: 0.375rem; width: 0.375rem; border-radius: 9999px; background-color: #34d399;"></span>
            Agent online · monitoring 14 zones
        </span>
        <h1 style="color: white !important; font-size: 2.25rem; font-weight: 800; margin-top: 1rem; margin-bottom: 0.5rem; letter-spacing: -0.025em; line-height: 1.15; border: none !important; padding: 0 !important; font-family: 'Inter', sans-serif;">PJM energy optimization agent</h1>
        <p style="color: #e2e8f0; font-size: 0.925rem; margin: 0; line-height: 1.5; font-family: 'Inter', sans-serif;">Replay clock 2018-01-01 14:00 · PJME hourly MW · LightGBM + hour/day-type anomalies · data {PJM_DATA_DIR}</p>
    </div>
    """,
    unsafe_allow_html=True
)

as_of = st.sidebar.text_input("as_of", AS_OF)
question = st.sidebar.text_area(
    "Ask the agent",
    "What is the peak tonight, are there anomalies, and what should we do?",
)
cooldown_seconds = 8
run_cooldown_until = st.session_state.get("run_cooldown_until", 0.0)
remaining_wait = max(0, int(round(run_cooldown_until - time.time())))
run_clicked = st.sidebar.button(
    "Run agent" if remaining_wait <= 0 else f"Please wait {remaining_wait}s",
    type="primary",
    disabled=remaining_wait > 0,
)
if run_clicked:
    st.session_state.run_cooldown_until = time.time() + cooldown_seconds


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
        .mark_line(strokeWidth=3)
        .encode(
            x=alt.X("datetime:T", title="Time"),
            y=alt.Y("mw:Q", title="MW", scale=alt.Scale(zero=False)),
            color=alt.Color(
                "series:N",
                scale=alt.Scale(domain=["actual_mw", "predicted_mw"], range=["#1d6ff2", "#18b26b"]),
                legend=alt.Legend(title="Series")
            ),
        )
    )
    layers = [lines]
    if not flag_df.empty:
        layers.append(
            alt.Chart(flag_df)
            .mark_point(color="#e0342c", size=90, filled=True)
            .encode(
                x="datetime:T",
                y=alt.Y("mw:Q"),
                tooltip=["timestamp", "mw", "zscore", "day_type"]
            )
        )
    chart_obj = (
        alt.layer(*layers)
        .resolve_scale(y="shared")
        .properties(height=320)
        .configure_axis(
            labelFont="Inter, sans-serif",
            titleFont="Inter, sans-serif",
            labelColor="#5b7288",
            titleColor="#0b1a2b",
            gridColor="#eef2f6",
            domain=False,
            ticks=False
        )
        .configure_legend(
            labelFont="Inter, sans-serif",
            titleFont="Inter, sans-serif",
            labelColor="#5b7288",
            titleColor="#0b1a2b"
        )
        .configure_view(
            stroke=None
        )
    )
    st.altair_chart(chart_obj, use_container_width=True)
except Exception:  # noqa: BLE001
    st.line_chart(merged.set_index("datetime")[["actual_mw", "predicted_mw"]])

if not flag_df.empty:
    st.caption("Red markers = hours ≥ ~2.75 σ from the hour-of-day × day-type baseline.")

    def _priority(zscore: float) -> str:
        z = abs(float(zscore))
        if z >= 4.0:
            return "High"
        if z >= 3.2:
            return "Medium"
        return "Low"

    top_table = pd.DataFrame(
        {
            "Timestamp": pd.to_datetime(flag_df["timestamp"]).dt.strftime("%Y-%m-%d %H:%M:%S"),
            "Predicted MW": pd.to_numeric(flag_df["typical_mw"], errors="coerce").round(2),
            "Actual MW": pd.to_numeric(flag_df["mw"], errors="coerce").round(2),
            "z-Score": pd.to_numeric(flag_df["zscore"], errors="coerce").round(2),
            "Day Type": flag_df["day_type"].astype(str).str.title(),
            "Priority": pd.to_numeric(flag_df["zscore"], errors="coerce").fillna(0.0).map(_priority),
        }
    )
    st.dataframe(
        top_table,
        hide_index=True,
        use_container_width=True,
        column_config={
            "Predicted MW": st.column_config.NumberColumn(format="%.2f"),
            "Actual MW": st.column_config.NumberColumn(format="%.2f"),
            "z-Score": st.column_config.NumberColumn(format="%.2f"),
        },
    )

out: dict = {}
with st.expander("🔍 Raw tool calls", expanded=False):
    trace_container = st.container()
    if run_clicked:
        rendered_events: list[dict] = []

        def on_event(event: dict) -> None:
            kind = event.get("type")
            rendered_events.append(event)
            trace_container.empty()
            with trace_container:
                for idx, ev in enumerate(rendered_events, start=1):
                    ev_type = str(ev.get("type") or "event")
                    if ev_type == "tool_call":
                        st.markdown(f"**{idx}. Tool call:** `{ev.get('name')}`")
                        st.json(ev.get("arguments") or {}, expanded=False)
                    elif ev_type == "tool_result":
                        st.markdown(f"**{idx}. Tool result:** `{ev.get('name')}`")
                        st.json(ev.get("result") or {}, expanded=False)
                    elif ev_type in {"model", "note", "error"}:
                        payload = {"type": ev_type, "text": ev.get("text") or ""}
                        st.code(json.dumps(payload, indent=2, default=str), language="json")
                    else:
                        st.code(json.dumps(ev, indent=2, default=str), language="json")

            if kind == "tool_call":
                return
            elif kind == "tool_result":
                return
            elif kind in {"model", "note", "error"}:
                return

        out = run_energy_agent(question, as_of=as_of, on_event=on_event)
        source_label = out.get("source_note") or out.get("source") or "done"
        st.success(source_label)
    else:
        st.info("Click **Run agent** in the sidebar to stream Groq tool calls (forecast → anomaly → recommend).")

if run_clicked:
    summary_text = out.get("summary") or ""
    st.subheader("Summary")
    st.markdown(summary_text)

    actions = list((out.get("actions") or rec.get("actions") or []))
    if actions:
        for action in actions:
            if not action.get("action_item"):
                action["action_item"] = action.get("title") or action.get("action") or "Operational command"

        table_df = pd.DataFrame(actions)[[
            "rank",
            "action_item",
            "mw_impact",
            "estimated_savings_inr",
            "detail",
        ]].rename(
            columns={
                "rank": "Rank",
                "action_item": "Action",
                "mw_impact": "MW impact",
                "estimated_savings_inr": "Est. savings (₹)",
                "detail": "Detail",
            }
        )
        st.subheader("Recommended actions")
        st.dataframe(table_df, hide_index=True, use_container_width=True)

        total = int(sum(float(a.get("estimated_savings_inr", 0)) for a in actions))
        st.markdown(f"**Total estimated savings:** ₹{total:,}")
    else:
        st.subheader("Recommended actions")
        st.info("No recommended actions were generated.")
