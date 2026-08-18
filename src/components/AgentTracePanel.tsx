import { useEffect, useState } from 'react';
import { SparklesIcon } from 'lucide-react';
import { useEnergy } from '../context/useEnergy';
import { ToolTraceList } from './ToolTraceList';

const DEFAULT_QUESTION = 'What is the peak tonight, are there anomalies, and what should we do?';
const RATE_LIMIT_COOLDOWN_SECONDS = 8;

export function AgentTracePanel() {
  const { agentRun, runAgent } = useEnergy();
  const running = agentRun.status === 'running';
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));

  useEffect(() => {
    if (!cooldownUntil) return;
    const timer = window.setTimeout(() => setCooldownUntil(0), Math.max(0, cooldownUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [cooldownUntil]);

  return (
    <section
      aria-labelledby="trace-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#06213f] text-white">
            <SparklesIcon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="trace-heading" className="text-lg font-bold tracking-tight text-ink-900">
              Agent tool trace
            </h2>
            <p className="text-sm text-ink-500">
              Groq function calling over forecast(), detect_anomaly(), recommend()
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (remaining > 0 || running) return;
            setCooldownUntil(Date.now() + RATE_LIMIT_COOLDOWN_SECONDS * 1000);
            void runAgent(DEFAULT_QUESTION);
          }}
          disabled={running || remaining > 0}
          className="rounded-lg bg-energy-blue px-3 py-1.5 text-sm font-semibold text-white transition-colors duration-150 ease-out-expo hover:bg-[#1559c9] focus:outline-none focus-visible:ring-2 focus-visible:ring-energy-blue disabled:opacity-50">
          {running ? 'Running…' : remaining > 0 ? `Wait ${remaining}s` : 'Run agent'}
        </button>
      </div>

      <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
        {agentRun.status === 'idle' && (
          <p className="text-sm text-ink-500">
            Click Run agent or Ask AI to stream tool calls (forecast → anomaly → recommend).
          </p>
        )}
        {agentRun.status === 'running' && agentRun.toolTrace.length === 0 && (
          <p className="text-sm text-ink-500">Calling the energy agent…</p>
        )}
        {agentRun.toolTrace.length > 0 && <ToolTraceList events={agentRun.toolTrace} />}
        {agentRun.status === 'done' && agentRun.summary && (
          <p className="mt-4 whitespace-pre-wrap border-t border-slate-200 pt-4 text-sm leading-relaxed text-ink-700">
            {agentRun.summary}
          </p>
        )}
        {agentRun.source && agentRun.status === 'done' && (
          <p className="mt-3 text-[10px] font-medium uppercase tracking-wide text-ink-500">
            {agentRun.sourceNote ?? (agentRun.source === 'llm' ? 'Groq tool calls' : 'Local tools')}
          </p>
        )}
        {remaining > 0 && (
          <p className="mt-3 text-xs text-ink-500">Please wait {remaining}s before running again.</p>
        )}
      </div>
    </section>
  );
}
