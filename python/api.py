"""JSON API wrapping energy_opt tools for the Vite React dashboard."""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

_PYTHON_DIR = Path(__file__).resolve().parent
if str(_PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(_PYTHON_DIR))

import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from energy_opt.agent import run_energy_agent
from energy_opt.anomaly import detect_anomaly
from energy_opt.config import AS_OF
from energy_opt.features import load_featured
from energy_opt.forecast import forecast
from energy_opt.recommend import recommend

app = FastAPI(title="PJM Energy Optimization API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ForecastBody(BaseModel):
    as_of: str | None = None
    horizon_hours: int = Field(default=12, ge=1, le=48)


class AnomalyBody(BaseModel):
    as_of: str | None = None
    window_hours: int = Field(default=24, ge=1, le=168)


class RecommendBody(BaseModel):
    as_of: str | None = None
    forecast_result: dict[str, Any] | None = None
    anomaly_result: dict[str, Any] | None = None


class AgentBody(BaseModel):
    question: str = ""
    as_of: str | None = None
    stream: bool = True


def jsonable(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k): jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [jsonable(v) for v in obj]
    if hasattr(obj, "item") and not isinstance(obj, (bytes, str)):
        try:
            return obj.item()
        except Exception:  # noqa: BLE001
            return str(obj)
    if isinstance(obj, (str, int, float, bool)) or obj is None:
        return obj
    return str(obj)


def _as_of(value: str | None) -> str:
    return value or AS_OF


def _with_lookback(fc: dict[str, Any], as_of: str, lookback_hours: int = 24) -> dict[str, Any]:
    """Attach recent actual MW so the UI can chart actual vs forecast like Streamlit."""
    now = pd.Timestamp(as_of)
    frame = load_featured()
    window = frame[(frame["datetime"] >= now - pd.Timedelta(hours=lookback_hours)) & (frame["datetime"] <= now)]
    lookback = [
        {
            "timestamp": pd.Timestamp(row["datetime"]).strftime("%Y-%m-%d %H:%M:%S"),
            "actual_mw": round(float(row["mw"])),
        }
        for _, row in window.iterrows()
        if pd.notna(row["mw"])
    ]
    out = dict(fc)
    out["lookback"] = lookback
    return out


def _agent_payload(result: dict[str, Any]) -> dict[str, Any]:
    return {
        "summary": result.get("summary") or "",
        "actions": result.get("actions") or [],
        "toolTrace": result.get("events") or [],
        "source": result.get("source") or "local",
        "sourceNote": result.get("source_note") or result.get("sourceNote") or None,
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "as_of": AS_OF}


@app.post("/api/forecast")
def forecast_endpoint(body: ForecastBody) -> dict[str, Any]:
    as_of = _as_of(body.as_of)
    try:
        fc = forecast(as_of=as_of, horizon_hours=body.horizon_hours)
        return jsonable(_with_lookback(fc, as_of))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/anomaly")
def anomaly_endpoint(body: AnomalyBody) -> dict[str, Any]:
    as_of = _as_of(body.as_of)
    try:
        return jsonable(detect_anomaly(as_of=as_of, window_hours=body.window_hours))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/recommend")
def recommend_endpoint(body: RecommendBody) -> dict[str, Any]:
    as_of = _as_of(body.as_of)
    try:
        return jsonable(
            recommend(
                forecast_result=body.forecast_result,
                anomaly_result=body.anomaly_result,
                as_of=as_of,
            )
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/agent")
async def agent_endpoint(body: AgentBody) -> Any:
    question = (body.question or "").strip() or (
        "What is the peak tonight, are there anomalies, and what should we do?"
    )
    as_of = _as_of(body.as_of)

    if not body.stream:
        try:
            result = await asyncio.to_thread(run_energy_agent, question, as_of)
            return jsonable(_agent_payload(result))
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    def on_event(event: dict[str, Any]) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, jsonable(event))

    async def produce() -> None:
        try:
            result = await asyncio.to_thread(run_energy_agent, question, as_of, on_event)
            await queue.put({"type": "done", **jsonable(_agent_payload(result))})
        except Exception as exc:  # noqa: BLE001
            await queue.put({"type": "error", "text": str(exc)})
            await queue.put(
                {
                    "type": "done",
                    "summary": f"Agent failed: {exc}",
                    "actions": [],
                    "toolTrace": [],
                    "source": "local",
                }
            )
        finally:
            await queue.put(None)

    async def event_stream():
        task = asyncio.create_task(produce())
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield f"data: {json.dumps(item, default=str)}\n\n"
        finally:
            await task

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
