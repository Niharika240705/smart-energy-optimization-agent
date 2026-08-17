import { ListChecksIcon } from 'lucide-react';
import { useEnergy } from '../context/useEnergy';
import { formatInr, formatLoad } from '../lib/format';

export function RecommendedActions() {
  const { analysis, live } = useEnergy();
  const actions = live.recommend?.actions ?? [];
  const usingLive = live.status === 'ready' && actions.length > 0;
  const fallback = analysis.recommendations;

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
        <ul className="mt-5 space-y-3">
          {actions.map((action) => (
            <li
              key={`${action.rank}-${action.action}`}
              className="rounded-lg border border-slate-200 p-4 transition-colors duration-150 ease-out-expo hover:border-slate-300">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-ink-900">
                  {action.rank}. {action.title}
                </p>
                <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-energy-green">
                  {formatInr(action.estimated_savings_inr)}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-ink-500">
                {formatLoad(action.mw_impact, 'MW')} impact
                {action.zone ? ` · ${action.zone}` : ''}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">{action.detail}</p>
            </li>
          ))}
        </ul>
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
    </section>
  );
}
