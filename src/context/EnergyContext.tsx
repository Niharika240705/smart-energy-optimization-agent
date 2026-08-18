/* eslint-disable react-refresh/only-export-components -- provider + context object */
import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { anomalies, buildingContext, forecast } from '../data/energy';
import { buildLiveChart, fetchAnomaly, fetchForecast, fetchRecommend } from '../lib/energyApi';
import { runEnergyAgent } from '../lib/energyAgentClient';
import { analyzeEnergy, miniTrendFromForecast } from '../lib/energyModels';
import type {
  AgentApiResult,
  AgentSource,
  ChatMessage,
  EnergyAnalysis,
  LiveAnomaly,
  LiveChartPoint,
  LiveForecast,
  LiveRecommend,
  RecommendAction,
  ToolTraceEvent
} from '../types/energy';

export type LiveStatus = 'loading' | 'ready' | 'offline';

export type LiveEnergyState = {
  status: LiveStatus;
  error: string | null;
  forecast: LiveForecast | null;
  anomaly: LiveAnomaly | null;
  recommend: LiveRecommend | null;
  chart: LiveChartPoint[];
};

export type AgentRunStatus = 'idle' | 'running' | 'done' | 'error';

export type AgentRunState = {
  status: AgentRunStatus;
  question: string | null;
  summary: string | null;
  actions: RecommendAction[];
  toolTrace: ToolTraceEvent[];
  source: AgentSource | null;
  sourceNote: string | null;
};

export type EnergyContextValue = {
  analysis: EnergyAnalysis;
  miniTrend: number[];
  live: LiveEnergyState;
  agentRun: AgentRunState;
  runAgent: (question: string, history?: ChatMessage[]) => Promise<AgentApiResult>;
};

const emptyLive: LiveEnergyState = {
  status: 'loading',
  error: null,
  forecast: null,
  anomaly: null,
  recommend: null,
  chart: []
};

const emptyAgent: AgentRunState = {
  status: 'idle',
  question: null,
  summary: null,
  actions: [],
  toolTrace: [],
  source: null,
  sourceNote: null
};

export const EnergyContext = createContext<EnergyContextValue | null>(null);

export function EnergyProvider({ children }: { children: ReactNode }) {
  const analysis = useMemo(() => analyzeEnergy(forecast, anomalies, buildingContext), []);
  const miniTrend = useMemo(() => miniTrendFromForecast(forecast).slice(-12), []);
  const [live, setLive] = useState<LiveEnergyState>(emptyLive);
  const [agentRun, setAgentRun] = useState<AgentRunState>(emptyAgent);

  useEffect(() => {
    let cancelled = false;
    const asOf = analysis.snapshot.asOf;

    void (async () => {
      try {
        const [fc, an] = await Promise.all([
          fetchForecast({ as_of: asOf, horizon_hours: 12 }),
          fetchAnomaly({ as_of: asOf, window_hours: 24 })
        ]);
        const rec = await fetchRecommend({
          as_of: asOf,
          forecast_result: fc,
          anomaly_result: an
        });
        if (cancelled) return;
        setLive({
          status: 'ready',
          error: null,
          forecast: fc,
          anomaly: an,
          recommend: rec,
          chart: buildLiveChart(fc, an.flags ?? [])
        });
      } catch (err) {
        if (cancelled) return;
        setLive({
          ...emptyLive,
          status: 'offline',
          error: err instanceof Error ? err.message : 'Python API unavailable'
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [analysis.snapshot.asOf]);

  const runAgent = useCallback(
    async (question: string, history: ChatMessage[] = []): Promise<AgentApiResult> => {
      const asOf = analysis.snapshot.asOf;
      setAgentRun({
        status: 'running',
        question,
        summary: null,
        actions: live.recommend?.actions ?? [],
        toolTrace: [],
        source: null,
        sourceNote: null
      });

      try {
        const reply = await runEnergyAgent({
          question,
          history,
          analysis,
          asOf,
          onEvent: (event) => {
            setAgentRun((prev) => ({
              ...prev,
              status: 'running',
              toolTrace: [...prev.toolTrace, event]
            }));
          }
        });
        const result: AgentApiResult = {
          summary: reply.text,
          actions: reply.actions?.length ? reply.actions : live.recommend?.actions ?? [],
          toolTrace: reply.toolTrace ?? [],
          source: reply.source,
          sourceNote: reply.sourceNote ?? (reply.source === 'llm' ? 'Groq tool calls' : null)
        };
        setAgentRun({
          status: 'done',
          question,
          summary: result.summary,
          actions: result.actions,
          toolTrace: result.toolTrace,
          source: result.source,
          sourceNote: result.sourceNote ?? null
        });
        return result;
      } catch (err) {
        setAgentRun((prev) => ({
          ...prev,
          status: 'error',
          summary: err instanceof Error ? err.message : 'Agent failed',
          sourceNote: prev.sourceNote ?? null
        }));
        throw err;
      }
    },
    [analysis, live.recommend?.actions]
  );

  const value = useMemo<EnergyContextValue>(
    () => ({ analysis, miniTrend, live, agentRun, runAgent }),
    [analysis, miniTrend, live, agentRun, runAgent]
  );

  return <EnergyContext.Provider value={value}>{children}</EnergyContext.Provider>;
}
