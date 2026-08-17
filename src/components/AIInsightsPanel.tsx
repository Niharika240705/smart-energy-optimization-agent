import { SparklesIcon } from 'lucide-react';
import { useEnergy } from '../context/useEnergy';
import { InsightCard } from './InsightCard';

type AIInsightsPanelProps = {
  onOpenChat: () => void;
};

export function AIInsightsPanel({ onOpenChat }: AIInsightsPanelProps) {
  const { analysis, live } = useEnergy();

  return (
    <section
      aria-labelledby="insights-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#06213f] text-white">
            <SparklesIcon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="insights-heading" className="text-lg font-bold tracking-tight text-ink-900">
              AI insights
            </h2>
            <p className="text-sm text-ink-500">
              {live.status === 'ready' ? 'From LightGBM + hour/day-type anomalies' : 'From PJM hourly MW · hour-of-week forecast'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenChat}
          className="rounded-lg px-3 py-1.5 text-sm font-semibold text-energy-blue transition-colors duration-150 ease-out-expo hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-energy-blue">
          Ask why
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
        {analysis.insights.map((insight) => (
          <InsightCard key={insight.id} insight={insight} />
        ))}
      </div>
    </section>
  );
}
