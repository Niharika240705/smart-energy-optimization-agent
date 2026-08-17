import React from 'react';
import { BarChart3Icon, ClockAlertIcon, LightbulbIcon, WalletIcon } from 'lucide-react';
import type { Insight } from '../types/energy';

const iconMap: Record<Insight['icon'], {node: React.ReactNode;chip: string;}> = {
  peak: {
    node: <ClockAlertIcon className="h-5 w-5" aria-hidden="true" />,
    chip: 'bg-amber-100 text-alert-med'
  },
  usage: {
    node: <BarChart3Icon className="h-5 w-5" aria-hidden="true" />,
    chip: 'bg-red-100 text-alert-high'
  },
  action: {
    node: <LightbulbIcon className="h-5 w-5" aria-hidden="true" />,
    chip: 'bg-blue-100 text-energy-blue'
  },
  savings: {
    node: <WalletIcon className="h-5 w-5" aria-hidden="true" />,
    chip: 'bg-emerald-100 text-energy-green'
  }
};

export function InsightCard({ insight }: {insight: Insight;}) {
  const icon = iconMap[insight.icon];

  return (
    <article className="flex gap-4 rounded-lg border border-slate-200 bg-white p-4 transition-[transform,border-color] duration-150 ease-out-expo hover:-translate-y-0.5 hover:border-slate-300">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${icon.chip}`}>
        {icon.node}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{insight.label}</p>
        <p className="mt-0.5 text-lg font-bold tracking-tight text-ink-900">{insight.value}</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-700">{insight.detail}</p>
      </div>
    </article>);

}