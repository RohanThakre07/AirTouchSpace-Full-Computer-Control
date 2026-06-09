
import { useEffect } from 'react';
import { AirtouchProvider } from './context/AirtouchContext';
import { useAirtouchApp } from './hooks/useAirtouchApp';

// Modular components
import { Header } from './components/Header';
import { AirtouchToolbar } from './components/AirtouchToolbar';
import { TrackingFeed } from './components/TrackingFeed';
import { PrecisionPanel } from './components/PrecisionPanel';
import { LocalBridgePanel } from './components/LocalBridgePanel';
import { LocalBrainConsole } from './components/LocalBrainConsole';
import { SandboxPlayground } from './components/SandboxPlayground';
import { VirtualCursor } from './components/VirtualCursor';

export default function App() {
  const app = useAirtouchApp();

  useEffect(() => {
    const c = document.getElementById('virtual-cursor');
    if (c) c.style.opacity = app.isTracking ? '1' : '0';
  }, [app.isTracking]);

  return (
    <AirtouchProvider value={app}>
      <div className="min-h-screen bg-neutral-950 text-neutral-200 font-sans p-4 md:p-8 flex flex-col items-center select-none overflow-x-hidden overflow-y-auto">
        <div className="w-full max-w-6xl space-y-8">
          <Header />
          <AirtouchToolbar />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 space-y-6">
                  <TrackingFeed />
              </div>

              <div className="lg:col-span-5 space-y-6">
                  <PrecisionPanel />
                  <LocalBridgePanel />
                  <LocalBrainConsole />
                  <SandboxPlayground />
              </div>
          </div>

          <VirtualCursor />
        </div>
      </div>
    </AirtouchProvider>
  );
}
