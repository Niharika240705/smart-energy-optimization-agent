import { motion } from 'framer-motion';
import { ActivityIcon } from 'lucide-react';
import { formatLoad } from '../lib/format';
import { useEnergy } from '../context/useEnergy';

const WIDTH = 520;
const HEIGHT = 220;

function buildPath(values: number[]): string {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * WIDTH;
      const y = HEIGHT - ((v - min) / span) * (HEIGHT - 24) - 12;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function HeroChartPreview() {
  const { analysis, miniTrend } = useEnergy();
  const line = buildPath(miniTrend);
  const area = `${line} L${WIDTH},${HEIGHT} L0,${HEIGHT} Z`;
  const minutes = analysis.minutesToPeak;
  const peakCaption =
    minutes > 0 ? `Peak in ~${minutes} min` : minutes === 0 ? 'Peak window now' : 'Peak already passed';

  return (
    <div className="rounded-2xl bg-white/10 p-5 shadow-2xl shadow-black/30 ring-1 ring-inset ring-white/15 backdrop-blur-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ActivityIcon className="h-4 w-4 text-emerald-300" aria-hidden="true" />
          Live load curve
        </div>
        <span className="text-xs font-medium text-slate-300">last 12 hrs</span>
      </div>

      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="mt-4 h-44 w-full sm:h-52"
        role="img"
        aria-label="Preview of the live building load curve trending upward over the last twelve hours">
        <defs>
          <linearGradient id="heroFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1="0"
            x2={WIDTH}
            y1={HEIGHT * f}
            y2={HEIGHT * f}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
          />
        ))}

        <motion.path
          d={area}
          fill="url(#heroFill)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.5, ease: [0.23, 1, 0.32, 1] }}
        />

        <motion.path
          d={line}
          fill="none"
          stroke="#6ee7b7"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.1, ease: [0.23, 1, 0.32, 1] }}
        />
      </svg>

      <div className="mt-4 flex items-end justify-between border-t border-white/15 pt-4">
        <div>
          <p className="text-xs font-medium text-slate-300">Right now</p>
          <p className="text-2xl font-bold tracking-tight text-white">
            {formatLoad(analysis.snapshot.currentUsage, analysis.snapshot.unit)}
          </p>
        </div>
        <p className="text-sm font-semibold text-emerald-300">{peakCaption}</p>
      </div>
    </div>
  );
}
