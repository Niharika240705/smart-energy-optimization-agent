import { ListChecksIcon } from 'lucide-react';
import { useEnergy } from '../context/useEnergy';
import { formatInr, formatLoad } from '../lib/format';

export function RecommendedActions() {
  const { analysis, live } = useEnergy();
  const actions = live.recommend?.actions ?? [];
  const usingLive = live.status === 'ready' && actions.length > 0;
  const fallback = analysis.recommendations;

  const formatTrigger = (action: (typeof actions)[number]) => {
    if (action.trigger === 'anomaly') {
      return action.zone ? `Anomaly in ${action.zone} zone (high z-score)` : 'Anomaly detection';
    }
    if (action.trigger === 'predicted_peak') {
      if (action.title.toLowerCase().includes('shift')) return 'Predicted peak';
      if (action.title.toLowerCase().includes('pre-heat') || action.title.toLowerCase().includes('pre-cool'))
        return 'Anticipated ramp to peak';
      if (action.title.toLowerCase().includes('thermostat')) return 'Peak-window load shedding';
      if (action.title.toLowerCase().includes('lighting')) return 'Minor peak-window savings';
      return 'Predicted peak';
    }
    return action.trigger || 'Operational trigger';
  };

  const totalSavings = usingLive
    ? (live.recommend?.total_estimated_savings_inr ?? actions.reduce((sum, action) => sum + action.estimated_savings_inr, 0))
    : 0;

  return (
    <section
      aria-labelledby="actions-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="actions-heading" className="text-lg font-bold tracking-tight text-ink-900">
            Recommended actions
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {usingLive
              ? 'Ranked by estimated ₹ savings from peak shift and flagged hours.'
              : live.status === 'loading'
                ? 'Loading recommend() from the Python API…'
                : 'From the dashboard models until the Python API is running.'}
          </p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-energy-blue">
          <ListChecksIcon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>

      {usingLive ? (
        <div className="mt-5 overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-slate-200 text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-ink-900">
                <th className="border-b border-slate-200 px-3 py-3 font-semibold">Rank</th>
                <th className="border-b border-slate-200 px-3 py-3 font-semibold">Action</th>
                <th className="border-b border-slate-200 px-3 py-3 font-semibold">Why / Trigger</th>
                <th className="border-b border-slate-200 px-3 py-3 font-semibold">Expected MW impact</th>
                <th className="border-b border-slate-200 px-3 py-3 font-semibold">Estimated ₹ savings</th>
              </tr>
            </thead>
            <tbody>
              {actions.map((action) => (
                <tr key={`${action.rank}-${action.action}`} className="bg-white even:bg-slate-50/40">
                  <td className="border-b border-slate-200 px-3 py-3 font-medium text-ink-700">{action.rank}</td>
                  <td className="border-b border-slate-200 px-3 py-3 text-ink-900">{action.action_item || action.title}</td>
                  <td className="border-b border-slate-200 px-3 py-3 text-ink-700">
                    {formatTrigger(action)}
                  </td>
                  <td className="border-b border-slate-200 px-3 py-3 text-ink-700">
                    {formatLoad(action.mw_impact, 'MW')} reduction
                  </td>
                  <td className="border-b border-slate-200 px-3 py-3 font-semibold text-ink-900">
                    ₹{formatInr(action.estimated_savings_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ol className="mt-5 space-y-3">
          {fallback.map((item, index) => (
            <li
              key={item}
              className="rounded-lg border border-slate-200 p-4 text-sm leading-relaxed text-ink-700">
              <span className="font-semibold text-ink-900">{index + 1}. </span>
              {item}
            </li>
          ))}
        </ol>
      )}

      {usingLive && (
        <p className="mt-5 text-sm text-ink-700">
          <span className="font-semibold">Total estimated savings:</span> ₹{formatInr(totalSavings)} for tonight&apos;s operations.
          Implement the top-ranked actions first (Dominion inspection, then load-shifting) to capture the largest cost benefit.
        </p>
      )}
    </section>
  );
}
