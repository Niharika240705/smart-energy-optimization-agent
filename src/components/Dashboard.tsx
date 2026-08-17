import { AgentTracePanel } from './AgentTracePanel';
import { AIInsightsPanel } from './AIInsightsPanel';
import { AnomalyPanel } from './AnomalyPanel';
import { EnergyOverview } from './EnergyOverview';
import { ForecastChart } from './ForecastChart';
import { RecommendedActions } from './RecommendedActions';
import { SavingsCard } from './SavingsCard';
import { useEnergy } from '../context/useEnergy';

type DashboardProps = {
  onOpenChat: () => void;
};

export function Dashboard({ onOpenChat }: DashboardProps) {
  const { analysis } = useEnergy();

  return (
    <main id="dashboard" className="mx-auto w-full max-w-7xl px-6 py-12 lg:px-10 lg:py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink-900">Operations overview</h2>
          <p className="mt-1 text-sm text-ink-500">
            {analysis.snapshot.campus} · {analysis.snapshot.asOf} · {analysis.snapshot.zonesMonitored}{' '}
            zones
          </p>
        </div>
        <p className="text-sm text-ink-500">Tariff window: peak {analysis.peakWindowLabel}</p>
      </div>

      <div className="mt-8 space-y-6">
        <EnergyOverview />

        <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <ForecastChart />
            <AnomalyPanel />
          </div>
          <div className="space-y-6">
            <AIInsightsPanel onOpenChat={onOpenChat} />
            <RecommendedActions />
            <SavingsCard />
          </div>
        </div>

        <AgentTracePanel />
      </div>
    </main>
  );
}
