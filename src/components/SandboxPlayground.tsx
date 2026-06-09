import { motion, AnimatePresence } from 'motion/react';
import { Activity } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

export function SandboxPlayground() {
  const {
    zoomFactor,
    bgColor,
    setBgColor,
    addLog,
    logs,
  } = useAirtouch();
  return (
    <div 
        className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 flex flex-col shadow-xl space-y-6 transition-transform duration-100 ease-out"
        style={{ transform: `scale(${zoomFactor})`, transformOrigin: 'center center' }}
    >
        <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
               <Activity className="w-4.5 h-4.5 text-[#10b981]" />
               <h2 className="text-base font-semibold text-white">Virtual Sandbox</h2>
            </div>
            <div className="flex gap-1.5 items-center">
               <span className="text-[10px] font-mono tracking-wide px-2 py-0.5 bg-purple-950/40 border border-purple-900/30 text-purple-300 rounded font-bold uppercase">
                   Scroll Supported
               </span>
               <span className="text-[10px] font-mono tracking-wide px-2 py-0.5 bg-cyan-950/40 border border-cyan-900/30 text-cyan-300 rounded font-bold uppercase">
                   Zoom: {Math.round(zoomFactor * 100)}%
               </span>
            </div>
        </div>
        
        {/* Sandbox Grid Elements */}
        <div className="grid grid-cols-2 gap-4">
            
            {/* Dynamic Interactive Box */}
            <button 
                id="sandbox-bg-button"
                onClick={() => {
                  const colors = ['#0d9488', '#2563eb', '#9333ea', '#db2777', '#dc2626', '#16a34a'];
                  const nextColor = colors[Math.floor(Math.random() * colors.length)];
                  setBgColor(nextColor);
                  addLog(`Triggered Background Swap to: ${nextColor}`);
                }}
                className="clickable col-span-2 rounded-xl h-24 flex flex-col items-center justify-center transition-all duration-300 border border-neutral-800/50 shadow-inner group overflow-hidden relative cursor-pointer"
                style={{ backgroundColor: bgColor }}
            >
                <span className="text-white font-bold text-base drop-shadow-md z-10 transition-transform group-hover:scale-105">
                    Change Space Color
                </span>
                <span className="text-[10px] text-white/50 font-mono mt-1 z-10">
                    Click or Dwell to trigger
                </span>
                <div className="absolute inset-0 bg-white/0 group-hover:bg-white/10 transition-colors"></div>
            </button>

            <button 
                id="sandbox-action-a"
                onClick={() => addLog('Action A: Confirmed Event ✓')}
                className="clickable h-14 bg-neutral-800 hover:bg-neutral-750 border border-neutral-700/30 hover:border-cyan-500/10 rounded-xl flex items-center justify-center font-semibold text-neutral-200 transition-all active:scale-95 text-xs text-center"
            >
                Action Alpha
            </button>

            <button 
                id="sandbox-action-b"
                onClick={() => addLog('Action B: System Reset ✓')}
                className="clickable h-14 bg-neutral-800 hover:bg-neutral-750 border border-neutral-700/30 hover:border-cyan-500/10 rounded-xl flex items-center justify-center font-semibold text-neutral-200 transition-all active:scale-95 text-xs text-center"
            >
                Action Beta
            </button>
        </div>

        {/* Stream Logging lines */}
        <div className="border-t border-neutral-800/80 pt-4 h-32 overflow-hidden relative flex flex-col space-y-1 bg-neutral-950/20 rounded-lg p-2 font-mono text-xs">
            <div className="text-[10px] text-neutral-500 mb-1 border-b border-neutral-900 pb-1">Activity Log Terminal:</div>
            <div className="flex-1 overflow-y-auto space-y-1 scrollbar-none">
              <AnimatePresence>
                  {logs.map((log, i) => (
                      <motion.div 
                          key={i + log}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: Math.max(0.2, 1 - i * 0.16), x: 0 }}
                          className="text-neutral-400 flex items-start gap-1"
                      >
                          <span className="text-cyan-500/80 shrink-0">&gt;</span>
                          <span>{log}</span>
                      </motion.div>
                  ))}
              </AnimatePresence>
            </div>
        </div>
    </div>
  );
}
