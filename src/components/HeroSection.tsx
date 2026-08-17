import { motion } from 'framer-motion';
import { ArrowRightIcon, SparklesIcon } from 'lucide-react';
import { formatInr } from '../lib/format';
import { useEnergy } from '../context/useEnergy';
import { HeroChartPreview } from './HeroChartPreview';

type HeroSectionProps = {
  onOpenChat: () => void;
};

export function HeroSection({ onOpenChat }: HeroSectionProps) {
  const { analysis } = useEnergy();
  const mtdLabel = formatInr(analysis.costSavingsInrMtd);

  return (
    <header className="relative overflow-hidden bg-gradient-to-br from-[#06213f] via-[#0b3b57] to-[#0d5f4a] text-white">
      <div className="mx-auto grid w-full max-w-7xl gap-12 px-6 py-16 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16 lg:px-10 lg:py-24">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-emerald-200 ring-1 ring-inset ring-white/15">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Agent online · monitoring {analysis.snapshot.zonesMonitored} zones
          </span>

          <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
            AI-Powered Smart Energy Optimization Agent
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-200 sm:text-lg">
            Predict. Detect. Optimize. Reduce energy waste intelligently.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <a
              href="#dashboard"
              className="group inline-flex items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-[#06213f] shadow-lg shadow-black/20 transition-[transform,background-color] duration-150 ease-out-expo hover:-translate-y-0.5 hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#06213f]">
              
              View Dashboard
              <ArrowRightIcon
                className="h-4 w-4 transition-transform duration-150 ease-out-expo group-hover:translate-x-0.5"
                aria-hidden="true" />
              
            </a>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-6 py-3 text-sm font-semibold text-white ring-1 ring-inset ring-white/25 transition-[transform,background-color] duration-150 ease-out-expo hover:-translate-y-0.5 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#06213f]">
              
              <SparklesIcon className="h-4 w-4" aria-hidden="true" />
              Ask AI Assistant
            </button>
          </div>

          <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-white/15 pt-6">
            <div>
              <dt className="text-xs font-medium uppercase text-slate-300">Waste cut</dt>
              <dd className="mt-1 text-2xl font-bold tracking-tight">{analysis.wasteCutPct}%</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-slate-300">Anomalies</dt>
              <dd className="mt-1 text-2xl font-bold tracking-tight">
                {analysis.snapshot.anomalies.length} open
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-slate-300">Saved MTD</dt>
              <dd className="mt-1 text-2xl font-bold tracking-tight">{mtdLabel}</dd>
            </div>
          </dl>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}>
          
          <HeroChartPreview />
        </motion.div>
      </div>
    </header>);

}