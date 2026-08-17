import React from 'react';
import { ClockIcon, TrendingDownIcon, TrendingUpIcon, ZapIcon } from 'lucide-react';
import { formatLoad } from '../lib/format';
import { useEnergy } from '../context/useEnergy';

type Metric = {
  label: string;
  value: string;
  caption: string;
  icon: React.ReactNode;
  tone: 'up' | 'down' | 'neutral';
};

const toneStyles: Record<Metric['tone'], { chip: string; value: string }> = {
  up: { chip: 'bg-red-50 text-alert-high', value: 'text-alert-high' },
  down: { chip: 'bg-emerald-50 text-energy-green', value: 'text-energy-green' },
  neutral: { chip: 'bg-blue-50 text-energy-blue', value: 'text-ink-900' }
};

export function EnergyOverview() {
  const { analysis, live } = useEnergy();
  const { snapshot } = analysis;
  const unit = snapshot.unit;
  const increase = snapshot.percentageIncrease;
  const livePeak = live.forecast?.peak;
  const lookback = live.forecast?.lookback;
  const liveActual = lookback && lookback.length > 0 ? lookback[lookback.length - 1].actual_mw : undefined;
  const peakLabel =
    live.status === 'ready' && livePeak?.timestamp
      ? livePeak.timestamp.slice(11, 16)
      : snapshot.peakTimeLabel;
  const peakCaption =
    live.status === 'ready' && livePeak
      ? `LightGBM ${formatLoad(livePeak.predicted_mw, unit)} at peak`
      : `Predicted ${formatLoad(snapshot.peakPredicted, unit)} at peak`;
  const usageValue =
    live.status === 'ready' && liveActual != null
      ? formatLoad(liveActual, unit)
      : formatLoad(snapshot.currentUsage, unit);
  const usageCaption = `PJME hourly load at ${snapshot.asOf}`;

  const metrics: Metric[] = [
    {
      label: 'Current usage',
      value: usageValue,
      caption: usageCaption,
      icon: <ZapIcon className="h-5 w-5" aria-hidden="true" />,
      tone: 'neutral'
    },
    {
      label: "Today's peak time",
      value: peakLabel,
      caption: peakCaption,
      icon: <ClockIcon className="h-5 w-5" aria-hidden="true" />,
      tone: 'neutral'
    },
    {
      label: 'Vs. last week',
      value: `${increase > 0 ? '+' : ''}${increase}%`,
      caption: `Yesterday ${snapshot.vsYesterdayPct > 0 ? '+' : ''}${snapshot.vsYesterdayPct}% · winter weekday replay`,
      icon: <TrendingUpIcon className="h-5 w-5" aria-hidden="true" />,
      tone: increase > 0 ? 'up' : 'down'
    },
    {
      label: 'Off-peak share',
      value: `${analysis.offPeakShareDeltaPct > 0 ? '+' : ''}${analysis.offPeakShareDeltaPct}%`,
      caption: `Today ${analysis.offPeakSharePct}% of energy is off-peak`,
      icon: <TrendingDownIcon className="h-5 w-5" aria-hidden="true" />,
      tone: analysis.offPeakShareDeltaPct < 0 ? 'up' : 'down'
    }
  ];

  return (
    <section aria-labelledby="overview-heading">
      <h2 id="overview-heading" className="sr-only">
        Energy overview
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((m) => {
          const tone = toneStyles[m.tone];
          return (
            <article
              key={m.label}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${tone.chip}`}>
                  {m.icon}
                </span>
                <h3 className="text-sm font-medium text-ink-500">{m.label}</h3>
              </div>
              <p className={`mt-4 text-3xl font-bold tracking-tight ${tone.value}`}>{m.value}</p>
              <p className="mt-auto pt-2 text-xs text-ink-500">{m.caption}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
