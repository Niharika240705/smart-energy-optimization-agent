from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from typing import Any, Callable

from energy_opt.anomaly import detect_anomaly
from energy_opt.config import groq_credentials, groq_model_candidates
from energy_opt.forecast import forecast
from energy_opt.recommend import recommend

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "forecast",
            "description": (
                "Predict next-hour PJME load and a short horizon using the trained LightGBM model "
                "on hour, day-of-week, holiday, lag (t-1, t-24, t-168), and temperature. "
                "Call first for peak, tonight, or expected load."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "as_of": {
                        "type": "string",
                        "description": "Naive timestamp YYYY-MM-DD HH:MM:SS. Default is the replay clock.",
                    },
                    "horizon_hours": {
                        "type": "integer",
                        "description": "Hours ahead to roll the forecast (default 10).",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "detect_anomaly",
            "description": (
                "Flag hours whose MW is more than ~2.75 std from the hour-of-day and day-type "
                "(weekday/weekend/holiday) baseline. Call for spikes or equipment inspection."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "as_of": {"type": "string"},
                    "window_hours": {"type": "integer", "description": "Lookback window, default 24."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "recommend",
            "description": (
                "Ranked actions (load shift, pre-cool/pre-heat, inspect a PJM zone) with ₹ savings. "
                "Call after forecast and/or detect_anomaly."
            ),
            "parameters": {
                "type": "object",
                "properties": {"as_of": {"type": "string"}},
            },
        },
    },
]

SYSTEM_PROMPT = """You are the PJM energy optimization agent.
Call tools instead of guessing MW, peaks, or rupees.
When to call:
- forecast: peaks, next hour, tonight, expected load
- detect_anomaly: spikes, abnormal load, which zone to inspect
- recommend: what to do, savings, ranked actions (after the other tools when possible)
Write a short natural-language summary, then a ranked action list.
For EVERY recommendation, strictly include these fields:
1) Action Item
2) Estimated Energy Saved
3) Estimated Cost Savings
4) Priority/Urgency (High/Medium/Low)
If a field is unavailable from tools, derive it from tool outputs and state it explicitly.
Use only numbers returned by tools. Never invent MW or ₹."""


def _format_structured_actions(actions: list[dict[str, Any]]) -> str:
    if not actions:
        return ""
    lines = ["Ranked recommendations (structured):"]
    for action in actions:
        cost_savings = action.get("estimated_cost_savings")
        if not cost_savings:
            cost_savings = f"₹{int(action.get('estimated_savings_inr') or 0):,}"
        lines.append(
            "\n".join(
                [
                    f"{action.get('rank', '-')}. Action Item: {action.get('action_item') or action.get('title')}",
                    f"   Estimated Energy Saved: {action.get('estimated_energy_saved') or '0.0 kWh'}",
                    f"   Estimated Cost Savings: {cost_savings}",
                    f"   Priority/Urgency: {action.get('priority') or 'Low'}",
                ]
            )
        )
    return "\n\n".join(lines)


def _dispatch(name: str, args: dict[str, Any], cache: dict[str, Any]) -> dict[str, Any]:
    as_of = args.get("as_of")
    if name == "forecast":
        result = forecast(as_of=as_of, horizon_hours=int(args.get("horizon_hours") or 10))
        cache["forecast"] = result
        return {
            "as_of": result["as_of"],
            "next_hour": result["next_hour"],
            "peak": result["peak"],
            "valid_mae_mw": result.get("valid_mae_mw"),
            "horizon_head": result["horizon"][:6],
        }
    if name == "detect_anomaly":
        result = detect_anomaly(as_of=as_of, window_hours=int(args.get("window_hours") or 24))
        cache["anomaly"] = result
        return {
            "as_of": result["as_of"],
            "count": result["count"],
            "latest": result.get("latest"),
            "flags": result.get("flags", [])[-8:],
        }
    if name == "recommend":
        result = recommend(
            forecast_result=cache.get("forecast"),
            anomaly_result=cache.get("anomaly"),
            as_of=as_of,
        )
        cache["recommend"] = result
        return result
    return {"error": f"unknown tool {name}"}


def _parse_retry_after(headers: dict[str, Any] | None) -> int:
    if not headers:
        return 0
    value = headers.get("retry-after") or headers.get("Retry-After")
    if value is None:
        return 0
    try:
        return int(str(value).strip())
    except ValueError:
        try:
            import email.utils

            return max(0, int(email.utils.parsedate_to_datetime(str(value)).timestamp() - time.time()))
        except Exception:  # noqa: BLE001
            return 0


def _chat(base: str, key: str, model: str, messages: list[dict[str, Any]], tools: list | None) -> dict[str, Any]:
    body: dict[str, Any] = {"model": model, "temperature": 0.2, "max_tokens": 2048, "messages": messages}
    if tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"
    req = urllib.request.Request(
        f"{base}/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)"
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _chat_with_retry(
    base: str,
    key: str,
    model: str,
    messages: list[dict[str, Any]],
    tools: list | None,
    attempts: int = 3,
) -> dict[str, Any]:
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            return _chat(base, key, model, messages, tools)
        except urllib.error.HTTPError as exc:
            last_error = exc
            if exc.code == 429:
                retry_after = _parse_retry_after(getattr(exc, "headers", {}) or {}) or 1
                if attempt < attempts:
                    time.sleep(retry_after)
                    continue
                raise
            raise
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            raise
    if last_error is not None:
        raise last_error
    raise RuntimeError("Groq request failed")


def _message_text(message: dict[str, Any]) -> str:
    content = message.get("content")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        return "".join(part.get("text") or "" for part in content if isinstance(part, dict)).strip()
    return ""


def run_local_tools(
    as_of: str | None,
    on_event: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    events: list[dict[str, Any]] = []
    cache: dict[str, Any] = {}

    def emit(event: dict[str, Any]) -> None:
        events.append(event)
        if on_event:
            on_event(event)

    for name in ("forecast", "detect_anomaly", "recommend"):
        emit({"type": "tool_call", "name": name, "arguments": {"as_of": as_of}})
        result = _dispatch(name, {"as_of": as_of}, cache)
        emit({"type": "tool_result", "name": name, "result": result})

    fc = cache["forecast"]
    an = cache["anomaly"]
    rec = cache["recommend"]
    actions = rec.get("actions") or []
    structured = _format_structured_actions(actions)
    summary = (
        f"Next hour {fc['next_hour']['predicted_mw']:,} MW, peak {fc['peak']['predicted_mw']:,} MW "
        f"at {fc['peak']['timestamp']}. {an['count']} anomal"
        f"{'y' if an['count'] == 1 else 'ies'} in-window.\n\n" + structured
    )
    emit({"type": "assistant", "text": summary})
    return {"summary": summary, "events": events, "source": "local", "actions": actions}


def run_energy_agent(
    question: str,
    as_of: str | None = None,
    on_event: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Groq function-calling loop over forecast, detect_anomaly, recommend."""
    key, base, model = groq_credentials()
    events: list[dict[str, Any]] = []

    def emit(event: dict[str, Any]) -> None:
        events.append(event)
        if on_event:
            on_event(event)

    if not key:
        emit({"type": "note", "text": "No API key — running tools locally."})
        local = run_local_tools(as_of, on_event=emit)
        local["events"] = events
        return local

    cache: dict[str, Any] = {}
    hint = f" Replay clock as_of={as_of}." if as_of else ""
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question.strip() + hint},
    ]
    last_rate_limit_seconds = 0

    def try_with_candidates() -> dict[str, Any]:
        nonlocal last_rate_limit_seconds
        last_error: Exception | None = None
        candidates = groq_model_candidates()
        for idx, candidate in enumerate(candidates):
            is_last = idx == len(candidates) - 1
            try:
                emit({"type": "model", "text": f"Calling {candidate}"})
                data = _chat_with_retry(base, key, candidate, messages, TOOLS, attempts=3)
                choice = (data.get("choices") or [{}])[0]
                message = choice.get("message") or {}
                tool_calls = message.get("tool_calls") or []
                if not tool_calls:
                    text = _message_text(message)
                    if text:
                        emit({"type": "assistant", "text": text})
                        rec = cache.get("recommend") or {}
                        return {
                            "summary": text,
                            "events": events,
                            "source": "llm",
                            "actions": rec.get("actions") or [],
                        }
                    break

                messages.append(message)
                for call in tool_calls:
                    fn = call.get("function") or {}
                    name = fn.get("name") or ""
                    try:
                        args = json.loads(fn.get("arguments") or "{}")
                    except json.JSONDecodeError:
                        args = {}
                    if as_of and "as_of" not in args:
                        args["as_of"] = as_of
                    emit({"type": "tool_call", "name": name, "arguments": args})
                    result = _dispatch(name, args, cache)
                    emit({"type": "tool_result", "name": name, "result": result})
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": call.get("id") or name,
                            "content": json.dumps(result),
                        }
                    )

                followup = _chat_with_retry(
                    base,
                    key,
                    candidate,
                    messages,
                    tools=None,
                    attempts=3,
                )
                summary_message = (followup.get("choices") or [{}])[0].get("message") or {}
                text = _message_text(summary_message)
                if text:
                    emit({"type": "assistant", "text": text})
                    rec = cache.get("recommend") or {}
                    return {
                        "summary": text,
                        "events": events,
                        "source": "llm",
                        "actions": rec.get("actions") or [],
                    }
                raise RuntimeError("No summary returned by Groq")
            except urllib.error.HTTPError as exc:
                last_error = exc
                if exc.code == 429:
                    last_rate_limit_seconds = _parse_retry_after(getattr(exc, "headers", {}) or {}) or 5
                    if not is_last:
                        continue
                    break
                if exc.code == 404:
                    emit({"type": "note", "text": f"Model {candidate} unavailable (404). Trying next route."})
                    if not is_last:
                        continue
                    break
                if not is_last:
                    continue
                raise
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                if not is_last:
                    continue
                raise

        if last_error is not None:
            raise last_error
        raise RuntimeError("Groq request failed")

    try:
        return try_with_candidates()
    except Exception as exc:  # noqa: BLE001
        if last_rate_limit_seconds:
            emit({"type": "note", "text": f"LLM rate limited. Using local tools after {last_rate_limit_seconds}s retry window."})
            local = run_local_tools(as_of, on_event=emit)
            local["source_note"] = f"local (rate limited — retrying in {last_rate_limit_seconds}s)"
            local["events"] = events
            return local
        if isinstance(exc, urllib.error.HTTPError) and exc.code == 404:
            emit({"type": "note", "text": "Requested model route is unavailable. Continuing with local tools."})
        else:
            emit({"type": "note", "text": "LLM unavailable. Continuing with local tools."})
        local = run_local_tools(as_of, on_event=emit)
        local["events"] = events
        return local

    rec = cache.get("recommend") or _dispatch("recommend", {"as_of": as_of}, cache)
    fc = cache.get("forecast") or {}
    peak = fc.get("peak") or {}
    summary = f"Peak {peak.get('predicted_mw')} MW at {peak.get('timestamp')}. See ranked actions."
    emit({"type": "assistant", "text": summary})
    return {"summary": summary, "events": events, "source": "llm", "actions": rec.get("actions") or []}
