import { useState } from 'react';
import { ChatWidget } from './components/ChatWidget';
import { Dashboard } from './components/Dashboard';
import { HeroSection } from './components/HeroSection';
import { EnergyProvider } from './context/EnergyContext';
import { useEnergy } from './context/useEnergy';

function AppShell() {
  const [chatOpen, setChatOpen] = useState(false);
  const { analysis, live } = useEnergy();

  return (
    <div className="min-h-full w-full bg-slate-50 text-ink-900">
      <HeroSection onOpenChat={() => setChatOpen(true)} />
      <Dashboard onOpenChat={() => setChatOpen(true)} />
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-xs text-ink-500 lg:px-10">
          <p>
            Smart Energy Optimization Agent ·{' '}
            {live.status === 'ready' ? 'LightGBM API' : analysis.snapshot.source} · replay{' '}
            {analysis.snapshot.asOf}
          </p>
          <p>
            {live.status === 'ready'
              ? `${live.anomaly?.count ?? 0} hour/day-type flags in-window`
              : `${analysis.snapshot.anomalies.length} zone alerts in the current feed`}
          </p>
        </div>
      </footer>
      <ChatWidget open={chatOpen} onOpenChange={setChatOpen} />
    </div>
  );
}

export function App() {
  return (
    <EnergyProvider>
      <AppShell />
    </EnergyProvider>
  );
}
