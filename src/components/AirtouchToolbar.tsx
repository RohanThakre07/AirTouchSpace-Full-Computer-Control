import { Cpu, Monitor } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

export function AirtouchToolbar() {
  const { controlMode, setControlMode } = useAirtouch();
  return (
    <div className="flex justify-center max-w-md mx-auto">
      <div className="bg-neutral-900/60 p-1 rounded-xl border border-neutral-800 flex w-full">
        <button
          onClick={() => setControlMode('app')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold rounded-lg transition-all ${
            controlMode === 'app'
              ? 'bg-neutral-800 text-white shadow-md border-b-2 border-cyan-500'
              : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/30'
          }`}
        >
          <Cpu className="w-3.5 h-3.5" />
          AI Landmarks
        </button>
        <button
          onClick={() => setControlMode('desktop')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold rounded-lg transition-all ${
            controlMode === 'desktop'
              ? 'bg-neutral-800 text-white shadow-md border-b-2 border-emerald-500'
              : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/30'
          }`}
        >
          <Monitor className="w-3.5 h-3.5" />
          Computer Control
        </button>
      </div>
    </div>
  );
}
