import type {
  AgentApiResult,
  AgentSource,
  AnomalyFlag,
  LiveAnomaly,
  LiveChartPoint,
  LiveForecast,
  LiveRecommend,
  RecommendAction,
  ToolTraceEvent
} from '../types/energy';

function apiUrl(path: string): string {
  const base = String(import.meta.env.VITE_ENERGY_API ?? '').replace(/\/$/, '');
  return `${base}${path}`;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${path} HTTP ${res.status}: ${text.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

export function chartTimeLabel(timestamp: string): string {
  const [date, time] = timestamp.split(' ');
  const hhmm = (time ?? '00:00:00').slice(0, 5);
  const md = (date ?? '').slice(5);
  return md ? `${md} ${hhmm}` : hhmm;
}

export function buildLiveChart(forecast: LiveForecast, flags: AnomalyFlag[]): LiveChartPoint[] {
  const byTs = new Map<string, LiveChartPoint>();

  for (const row of forecast.lookback ?? []) {
    byTs.set(row.timestamp, {
      timestamp: row.timestamp,
      time: chartTimeLabel(row.timestamp),
      actual: row.actual_mw,
      predicted: null,
      anomalyMw: null
    });
  }

  for (const row of forecast.horizon) {
    const existing = byTs.get(row.timestamp) ?? {
      timestamp: row.timestamp,
      time: chartTimeLabel(row.timestamp),
      actual: null,
      predicted: null,
      anomalyMw: null
    };
    existing.predicted = row.predicted_mw;
    if (row.actual_mw != null) existing.actual = row.actual_mw;
    byTs.set(row.timestamp, existing);
  }

  const flagMw = new Map(flags.map((flag) => [flag.timestamp, flag.mw]));
  return [...byTs.values()]
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((point) => ({
      ...point,
      anomalyMw: flagMw.get(point.timestamp) ?? null
    }));
}

export function fetchForecast(body: { as_of?: string; horizon_hours?: number } = {}) {
  return postJson<LiveForecast>('/api/forecast', body);
}

export function fetchAnomaly(body: { as_of?: string; window_hours?: number } = {}) {
  return postJson<LiveAnomaly>('/api/anomaly', body);
}

export function fetchRecommend(body: {
  as_of?: string;
  forecast_result?: LiveForecast;
  anomaly_result?: LiveAnomaly;
} = {}) {
  return postJson<LiveRecommend>('/api/recommend', body).then((data) => ({
    ...data,
    actions: (data.actions ?? []).map(normalizeRecommendAction)
  }));
}

function savingsPriority(estimatedSavingsInr: number): 'High' | 'Medium' | 'Low' {
  if (estimatedSavingsInr >= 100000) return 'High';
  if (estimatedSavingsInr >= 30000) return 'Medium';
  return 'Low';
}

function normalizeRecommendAction(raw: Partial<RecommendAction>): RecommendAction {
  const mwImpact = Number(raw.mw_impact ?? 0);
  const estimatedSavingsInr = Number(raw.estimated_savings_inr ?? 0);
  return {
    rank: Number(raw.rank ?? 0),
    action: String(raw.action ?? 'operational_action'),
    title: String(raw.title ?? raw.action_item ?? 'Operational action'),
    detail: String(raw.detail ?? ''),
    action_item: String(raw.action_item ?? raw.title ?? 'Operational action'),
    estimated_energy_saved: String(raw.estimated_energy_saved ?? `${(Math.max(mwImpact, 0) * 1000).toFixed(1)} kWh`),
    estimated_cost_savings: String(raw.estimated_cost_savings ?? `₹${Math.round(estimatedSavingsInr).toLocaleString('en-IN')}`),
    priority: raw.priority ?? savingsPriority(estimatedSavingsInr),
    trigger: String(raw.trigger ?? 'none'),
    mw_impact: mwImpact,
    estimated_savings_inr: estimatedSavingsInr,
    zone: raw.zone
  };
}

function asAgentResult(data: Partial<AgentApiResult> & { events?: ToolTraceEvent[] }): AgentApiResult {
  const source: AgentSource = data.source === 'llm' ? 'llm' : 'local';
  return {
    summary: (data.summary ?? '').trim(),
    actions: (data.actions ?? []).map(normalizeRecommendAction),
    toolTrace: data.toolTrace ?? data.events ?? [],
    source,
    sourceNote: data.sourceNote ?? (data.source === 'llm' ? 'Groq tool calls' : null)
  };
}

async function readAgentSse(
  res: Response,
  onEvent?: (event: ToolTraceEvent) => void
): Promise<AgentApiResult> {
  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Agent stream has no body');
  }

  const decoder = new TextDecoder();
  let buf = '';
  let summary = '';
  let actions: AgentApiResult['actions'] = [];
  let source: AgentSource = 'local';
  let sourceNote: string | null = null;
  const toolTrace: ToolTraceEvent[] = [];

  const handleBlock = (block: string) => {
    const line = block.split('\n').find((row) => row.startsWith('data: '));
    if (!line) return;
    const event = JSON.parse(line.slice(6)) as ToolTraceEvent & AgentApiResult;
    if (event.type === 'done') {
      summary = (event.summary ?? summary).trim();
      actions = (event.actions ?? actions).map(normalizeRecommendAction);
      source = event.source === 'llm' ? 'llm' : source;
      sourceNote = event.sourceNote ?? sourceNote ?? (event.source === 'llm' ? 'Groq tool calls' : null);
      if (!toolTrace.length && event.toolTrace?.length) {
        toolTrace.push(...event.toolTrace);
      }
      return;
    }
    toolTrace.push(event);
    onEvent?.(event);
    if (event.type === 'assistant' && event.text) {
      summary = event.text.trim();
    }
  };

  let streamDone = false;
  while (!streamDone) {
    const { done, value } = await reader.read();
    streamDone = done;
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep = buf.indexOf('\n\n');
    while (sep >= 0) {
      handleBlock(buf.slice(0, sep));
      buf = buf.slice(sep + 2);
      sep = buf.indexOf('\n\n');
    }
  }
  if (buf.trim()) handleBlock(buf);

  return { summary, actions, toolTrace, source, sourceNote };
}

export async function runPythonAgent(
  question: string,
  asOf?: string,
  onEvent?: (event: ToolTraceEvent) => void
): Promise<AgentApiResult> {
  const res = await fetch(apiUrl('/api/agent'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    },
    body: JSON.stringify({ question, as_of: asOf, stream: true })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`/api/agent HTTP ${res.status}: ${text.slice(0, 240)}`);
  }

  const ctype = res.headers.get('content-type') ?? '';
  if (ctype.includes('text/event-stream')) {
    return readAgentSse(res, onEvent);
  }

  return asAgentResult((await res.json()) as AgentApiResult);
}
