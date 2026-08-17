import { LeafIcon } from 'lucide-react';
import { formatInr } from '../lib/format';
import { useEnergy } from '../context/useEnergy';

export function SavingsCard() {
  const { analysis, live } = useEnergy();
  const liveTotal = live.recommend?.total_estimated_savings_inr;
  const headlineSavings = live.status === 'ready' && liveTotal != null ? liveTotal : analysis.costSavingsInrMtd;
  const dailyLabel =
    live.status === 'ready' && liveTotal != null
      ? `${formatInr(liveTotal)} from ranked actions`
      : `${formatInr(analysis.costSavingsInrPerDay)}/day`;

  const bars = [
    {
      label: 'Energy saved',
      value: analysis.energySavingsPct,
      display: `${analysis.energySavingsPct}%`,
      color: 'bg-energy-green'
    },
    {
      label: 'Peak load avoided',
      value: analysis.aboveThresholdPct,
      display: `${analysis.aboveThresholdPct}%`,
      color: 'bg-energy-teal'
    },
    {
      label: 'Carbon reduction',
      value: Math.min(analysis.energySavingsPct, 25),
      display: `${analysis.energySavingsPct}%`,
      color: 'bg-energy-blue'
    }
  ];

  const maxBar = 25;

  return (
    <section
      aria-labelledby="savings-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="savings-heading" className="text-lg font-bold tracking-tight text-ink-900">
            Cost &amp; savings
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {live.status === 'ready'
              ? 'Estimated ₹ savings from recommend() (peak tariff × campus share).'
              : 'Month to date, from tariff and demand models.'}
          </p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-energy-green">
          <LeafIcon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>

      <p className="mt-5 text-4xl font-extrabold tracking-tight text-ink-900">
        {formatInr(headlineSavings)}
      </p>
      <p className="mt-1 text-sm text-ink-500">
        Estimated saved ·{' '}
        <span className="font-semibold text-energy-green">{dailyLabel}</span>
        {live.status !== 'ready' ? ' run rate' : ''}
      </p>

      <dl className="mt-6 space-y-4 border-t border-slate-200 pt-5">
        {bars.map((b) => (
          <div key={b.label}>
            <div className="flex items-baseline justify-between">
              <dt className="text-sm text-ink-700">{b.label}</dt>
              <dd className="text-sm font-semibold text-ink-900">{b.display}</dd>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${b.color}`}
                style={{ width: `${Math.min(100, (b.value / maxBar) * 100)}%` }} />
            </div>
          </div>
        ))}
      </dl>

      <p className="mt-5 text-xs leading-relaxed text-ink-500">
        Equivalent to {analysis.carbonTonnesMtd.toLocaleString('en-US')} tonnes of CO₂e avoided this
        month (PJM-scale load).
      </p>
    </section>
  );
}
