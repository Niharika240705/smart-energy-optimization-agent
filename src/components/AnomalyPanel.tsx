import { AlertTriangleIcon } from 'lucide-react';
import { useEnergy } from '../context/useEnergy';
import { formatLoad } from '../lib/format';
import type { Anomaly } from '../types/energy';

const severityStyles: Record<Anomaly['severity'], string> = {
  High: 'bg-red-100 text-alert-high',
  Medium: 'bg-amber-100 text-alert-med',
  Low: 'bg-slate-100 text-ink-700'
};

function flagSeverity(zscore: number): Anomaly['severity'] {
  return Math.abs(zscore) >= 4 ? 'High' : 'Medium';
}

export function AnomalyPanel() {
  const { analysis, live } = useEnergy();
  const usingLive = live.status === 'ready';
  const flags = live.anomaly?.flags ?? [];
  const zoneAnomalies = analysis.snapshot.anomalies;
  const highCount = usingLive
    ? flags.filter((flag) => flagSeverity(flag.zscore) === 'High').length
    : zoneAnomalies.filter((a) => a.severity === 'High').length;
  const headline = usingLive
    ? flags.length
      ? `${flags.length} hour${flags.length === 1 ? '' : 's'} ≥ ~2.75 σ from the hour-of-day × day-type baseline.`
      : 'No hour/day-type flags in the 24h window.'
    : analysis.headline;

  return (
    <section
      aria-labelledby="anomaly-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="anomaly-heading" className="text-lg font-bold tracking-tight text-ink-900">
            Anomaly detection
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {usingLive
              ? 'Hours ≥ ~2.75 σ from the hour-of-day × weekday/weekend/holiday mean.'
              : 'Zone MW vs the same hour last week (hour-of-week baseline).'}
          </p>
        </div>
        <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-alert-high">
          {usingLive ? `${live.anomaly?.count ?? 0} flags` : `${highCount} critical`}
        </span>
      </div>

      <div className="mt-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
        <AlertTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-alert-high" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-[#7f1d1d]">{headline}</p>
      </div>

      {usingLive ? (
        <ul className="mt-5 space-y-3">
          {flags.map((flag) => {
            const severity = flagSeverity(flag.zscore);
            const zones = (flag.suspect_zones ?? []).map((z) => z.zone).join(', ');
            return (
              <li
                key={flag.timestamp}
                className="rounded-lg border border-slate-200 p-4 transition-colors duration-150 ease-out-expo hover:border-slate-300">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-ink-900">
                    {flag.timestamp.slice(11, 16)} · {flag.day_type}
                  </p>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${severityStyles[severity]}`}>
                    z {flag.zscore > 0 ? '+' : ''}
                    {flag.zscore}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-ink-500">
                  {formatLoad(flag.mw, 'MW')} vs typical {formatLoad(flag.typical_mw, 'MW')} · {flag.direction}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-ink-700">
                  {zones ? `Highest coincident zones: ${zones}.` : 'PJME system hour flagged against the day-type baseline.'}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="mt-5 space-y-3">
          {zoneAnomalies.map((a) => (
            <li
              key={a.id}
              className="rounded-lg border border-slate-200 p-4 transition-colors duration-150 ease-out-expo hover:border-slate-300">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-ink-900">{a.zone}</p>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${severityStyles[a.severity]}`}>
                  {a.severity}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-ink-500">
                {a.time} · deviation {a.delta}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">{a.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
