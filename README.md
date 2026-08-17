# Smart Energy Optimization Agent

Vite + React dashboard plus a Python agent (LightGBM forecast, hour/day-type anomalies, rule-based recommendations, Groq function calling). The Node UI is the primary demo. Streamlit is still available.

Replay clock: **2018-01-01 14:00** (latest complete day in the PJM archive). PJME is the system series. Temperature is Philadelphia hourly `temperature_2m` from Open-Meteo (no API key).

## Data + features

Calendar (hour, day-of-week, US federal holiday), lags t-1 / t-24 / t-168, and Open-Meteo temperature are joined in pandas and written to `data/pjm_features.csv.gz` and `src/data/pjmFeed.json`.

Default CSV dir: `/Users/niharikasingh/Documents/Hackathon/archive` (`PJME_hourly.csv` is the system series). Override with `PJM_DATA_DIR` if needed.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-data.txt
npm run ingest:pjm          # features + pjmFeed.json + anomaly baselines
npm run train:energy        # LightGBM next-hour model → models/forecast.joblib
```

Or:

```bash
.venv/bin/python scripts/engineer_features.py
.venv/bin/python scripts/train_forecast.py
```

## Run the demo (React + Python API)

The dashboard talks to a FastAPI wrapper around the same `energy_opt` tools Streamlit uses. CORS is enabled for `localhost` / `127.0.0.1`. Vite also proxies `/api/*` (except the old `/api/energy-agent` mock) to the Python server.

```bash
npm install
cp .env.example .env   # put your gsk_… key in OPENAI_API_KEY — never commit it
npm run dev:all        # FastAPI :8000 + Vite :5173
```

Or two terminals:

```bash
npm run dev:api        # http://127.0.0.1:8000  (docs at /docs)
npm run dev            # http://localhost:5173
```

| What | URL |
| --- | --- |
| React dashboard | http://localhost:5173 |
| Python API | http://127.0.0.1:8000 |
| OpenAPI docs | http://127.0.0.1:8000/docs |
| Health | http://127.0.0.1:8000/api/health |

API routes (all wrap `energy_opt`, no duplicated model logic):

| Method | Path | Tool |
| --- | --- | --- |
| POST | `/api/forecast` | `forecast()` + 24h actual lookback for the chart |
| POST | `/api/anomaly` | `detect_anomaly()` |
| POST | `/api/recommend` | `recommend()` |
| POST | `/api/agent` | `run_energy_agent()` — SSE stream of tool calls, or JSON `{ summary, actions, toolTrace }` |

Without the Python API, the Vite app still loads from `pjmFeed.json`. Ask AI then falls back to the old `/api/energy-agent` mock, then local facts.

Optional: set `VITE_ENERGY_API=http://127.0.0.1:8000` to call FastAPI directly (CORS already allows localhost). Default is same-origin via the Vite proxy.

## Streamlit demo

Chart of actual vs forecast, red anomaly markers, ranked actions with ₹ savings, and a live Groq tool-call trace.

```bash
npm run demo:energy
# or: .venv/bin/python -m streamlit run python/streamlit_app.py
```

The agent registers `forecast()`, `detect_anomaly()`, and `recommend()` as tools. Groq (`openai/gpt-oss-120b` at `https://api.groq.com/openai/v1`) decides which to call. Without a key, the same three functions run locally in order.

## Agent tools

| Function | What it does |
| --- | --- |
| `forecast(df=None, as_of=None)` | LightGBM next-hour (+ horizon) PJME MW. Loads `models/forecast.joblib`. |
| `detect_anomaly(df=None, as_of=None)` | Flags hours ≥ ~2.75 σ from hour-of-day × weekday/weekend/holiday mean. |
| `recommend(forecast_result, anomaly_result, as_of)` | Peak → pre-condition 2h / shift load; anomaly → inspect PJM zone. Savings = (flagged − typical MW) × ₹4500/MWh peak. |
| `run_energy_agent(question, as_of, on_event)` | Groq function-calling loop; `on_event` streams tool calls for the UI. |

Credentials are read from `.env` at runtime (`OPENAI_API_KEY`). Do not put the key in source.
