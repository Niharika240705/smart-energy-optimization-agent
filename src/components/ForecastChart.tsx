import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useEnergy } from '../context/useEnergy';

export function ForecastChart() {
  const { analysis, live } = useEnergy();
  const usingLive = live.status === 'ready' && live.chart.length > 0;
  const chartData = usingLive ? live.chart : analysis.snapshot.forecast;
  const now = usingLive && live.forecast ? live.chart.find((p) => p.timestamp === live.forecast?.as_of)?.time : analysis.snapshot.timeOfDay;
  const hasAnomalies = usingLive && live.chart.some((p) => p.anomalyMw != null);

  return (
    <section
      aria-labelledby="forecast-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="forecast-heading" className="text-xl font-bold tracking-tight text-ink-900">
            Energy forecast
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {usingLive
              ? 'Measured PJME load against LightGBM next-hour forecast. Red markers are hour/day-type anomalies.'
              : live.status === 'loading'
                ? 'Loading LightGBM forecast from the Python API…'
                : 'Measured PJME load against last-week hour-of-week forecast. Start the Python API for live LightGBM.'}
          </p>
        </div>
        <div className="flex items-center gap-5 text-xs font-medium text-ink-500">
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-5 rounded-full bg-energy-blue" aria-hidden="true" />
            Actual
          </span>
          <span className="flex items-center gap-2">
            <span
              className="h-0.5 w-5 rounded-full border-t-2 border-dashed border-energy-green"
              aria-hidden="true"
            />
            Predicted
          </span>
          {hasAnomalies && (
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-alert-high" aria-hidden="true" />
              Anomaly
            </span>
          )}
        </div>
      </div>

      <div className="mt-6 h-72 w-full sm:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <defs>
              <linearGradient id="predFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#18b26b" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#18b26b" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#eef2f6" vertical={false} />
            <XAxis
              dataKey="time"
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#5b7288', fontSize: 12 }}
              interval={2}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#5b7288', fontSize: 12 }}
              width={64}
              tickFormatter={(value: number) => `${Math.round(value / 1000)}k`}
              unit=" MW"
            />
            <Tooltip
              cursor={{ stroke: '#93a5b6', strokeWidth: 1 }}
              contentStyle={{
                borderRadius: 10,
                border: '1px solid #e2e8f0',
                boxShadow: '0 8px 24px rgba(11,26,43,0.08)',
                fontSize: 13
              }}
              formatter={(value, name) =>
                value == null ? ['—', String(name)] : [`${Number(value).toLocaleString('en-US')} MW`, String(name)]
              }
            />
            {now && (
              <ReferenceLine
                x={now}
                stroke="#93a5b6"
                strokeDasharray="4 4"
                label={{ value: 'now', position: 'top', fill: '#5b7288', fontSize: 11 }}
              />
            )}
            <Area
              type="monotone"
              dataKey="predicted"
              name="Predicted"
              stroke="#18b26b"
              strokeWidth={2}
              strokeDasharray="5 4"
              fill="url(#predFill)"
              dot={false}
              activeDot={{ r: 4 }}
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="actual"
              name="Actual"
              stroke="#1d6ff2"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 5 }}
              connectNulls={false}
            />
            {hasAnomalies && (
              <Scatter
                dataKey="anomalyMw"
                name="Anomaly"
                fill="#e0342c"
                shape={(props: { cx?: number; cy?: number; payload?: { anomalyMw?: number | null } }) => {
                  if (props.payload?.anomalyMw == null || props.cx == null || props.cy == null) {
                    return <g />;
                  }
                  return <circle cx={props.cx} cy={props.cy} r={5} fill="#e0342c" />;
                }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
