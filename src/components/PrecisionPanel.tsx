
import { Sliders, EyeOff, ShieldAlert, Zap, Magnet, Crosshair, Activity, Sparkles, Hand } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

export function PrecisionPanel() {
  const {
    excludeFace, setExcludeFace,
    dwellClick, setDwellClick,
    smoothingFactor, setSmoothingFactor,
    pinchThreshold, setPinchThreshold,
    magnetAssist, setMagnetAssist,
    addLog, sensitivity, setSensitivity,
    enableAcceleration, setEnableAcceleration,
    enableJitterShield, setEnableJitterShield,
    dwellDurationMs, setDwellDurationMs,
    recalibrateWorkspace,
    dominantHand, setDominantHand,
  } = useAirtouch();

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-5 shadow-lg">
      <div className="flex items-center justify-between border-b border-neutral-800/80 pb-3">
         <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-400 animate-pulse" />
            <h2 className="text-sm font-semibold text-neutral-200">Airtouch Precision Panel</h2>
         </div>
         <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest bg-neutral-950/50 px-2 py-0.5 rounded border border-neutral-800">Sensors Config</span>
      </div>

      {/* Dynamic Recalibration Zero-Point Control */}
      <div className="bg-cyan-950/20 border border-cyan-800/40 p-4 rounded-xl space-y-2.5">
        <div className="flex items-center gap-2">
          <Crosshair className="w-4 h-4 text-cyan-400" />
          <div>
            <p className="text-xs font-semibold text-neutral-200">Workspace Realignment</p>
            <p className="text-[10px] text-neutral-400 leading-normal">Maps your natural hand posture center directly to the screen center</p>
          </div>
        </div>
        <button 
          onClick={() => {
            recalibrateWorkspace();
            addLog("User triggered airtouch workspace calibration...");
          }}
          className="w-full bg-cyan-600/15 hover:bg-cyan-600/30 text-cyan-400 border border-cyan-500/30 font-mono text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-2 transition duration-200 cursor-pointer active:scale-[0.98]"
        >
          <Crosshair className="w-3.5 h-3.5 animate-spin-slow" />
          RE-CENTER AIRSPACE WORKSPACE
        </button>
      </div>

      {/* Dominant Active Controller Hand Toggle Option */}
      <div className="bg-neutral-950/40 border border-neutral-800/60 p-4 rounded-xl space-y-3">
           <div className="flex items-center gap-2">
              <Hand className="w-4 h-4 text-cyan-400" />
              <div>
                 <p className="text-xs font-semibold text-neutral-200">Active Controller Hand</p>
                 <p className="text-[10px] text-neutral-400 leading-normal">Sets which hand guides the virtual pointer cursor and gestures</p>
              </div>
           </div>
           <div className="flex p-0.5 bg-neutral-900 border border-neutral-800/80 rounded-lg">
              <button
                id="hand-toggle-left"
                onClick={() => {
                   setDominantHand('Left');
                   addLog("Switched Active Controller pointer to LEFT hand.");
                }}
                className={`flex-1 py-1 px-3 text-[10px] font-mono font-bold rounded-md transition duration-150 cursor-pointer ${
                   dominantHand === 'Left'
                     ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shadow-sm'
                     : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                🤚 LEFT HAND
              </button>
              <button
                id="hand-toggle-right"
                onClick={() => {
                   setDominantHand('Right');
                   addLog("Switched Active Controller pointer to RIGHT hand.");
                }}
                className={`flex-1 py-1 px-3 text-[10px] font-mono font-bold rounded-md transition duration-150 cursor-pointer ${
                   dominantHand === 'Right'
                     ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shadow-sm'
                     : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                🤚 RIGHT HAND (DEF)
              </button>
        </div>
      </div>

      {/* Pinch trigger threshold slider (if not dwell clicking) */}
      {!dwellClick && (
        <div className="space-y-2 pt-1">
           <div className="flex justify-between items-center text-xs">
              <span className="text-neutral-400 font-medium">Pinch Click Detection Range</span>
              <span className="font-mono text-cyan-400 text-xs font-bold">{(pinchThreshold * 100).toFixed(0)}%</span>
           </div>
           <input 
             type="range"
             min="0.1"
             max="0.6"
             step="0.02"
             value={pinchThreshold}
             onChange={(e) => setPinchThreshold(Number(e.target.value))}
             className="w-full accent-cyan-500 bg-neutral-800 h-1.5 rounded-lg cursor-pointer"
           />
           <p className="text-[9px] text-neutral-500 leading-normal">
              Adjust if pinching triggers too easily or is hard to engage. Lower values require tighter finger closure.
           </p>
        </div>
      )}

      {/* Dynamic Dwell Click Controls */}
      <div className="space-y-3 bg-neutral-950/40 p-3 rounded-xl border border-neutral-800/60">
         <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
               <Zap className="w-4 h-4 text-emerald-400" />
               <div>
                  <p className="text-xs font-semibold text-neutral-200">Dwell-to-Click (Hands-Free)</p>
                  <p className="text-[10px] text-neutral-500">Hold cursor still for a duration to trigger automatic clicks</p>
               </div>
            </div>
            <input 
               type="checkbox"
               checked={dwellClick}
               onChange={(e) => {
                  setDwellClick(e.target.checked);
                  addLog(e.target.checked ? "Enabled hands-free Dwell Click." : "Disabled hands-free Dwell Click.");
               }}
               className="w-4 h-4 rounded border-neutral-800 text-cyan-500 focus:ring-cyan-500 accent-cyan-500 cursor-pointer"
            />
         </div>

         {dwellClick && (
            <div className="space-y-2 pt-2 border-t border-neutral-800/40">
               <div className="flex justify-between items-center text-xs">
                  <span className="text-neutral-400 font-medium">Dwell Click Duration Limit</span>
                  <span className="font-mono text-emerald-400 text-xs font-bold">{(dwellDurationMs / 1000).toFixed(1)}s</span>
               </div>
               <input 
                 type="range"
                 min="400"
                 max="2000"
                 step="100"
                 value={dwellDurationMs}
                 onChange={(e) => {
                    setDwellDurationMs(Number(e.target.value));
                    addLog(`Adjusted dwell hold wait to ${(Number(e.target.value)/1000).toFixed(1)}s`);
                 }}
                 className="w-full accent-emerald-500 bg-neutral-850 h-1.5 rounded-lg cursor-pointer"
               />
            </div>
         )}
      </div>

      {/* Anti-Face Tracking Safeguards */}
      <div className="space-y-3 bg-neutral-950/40 p-3 rounded-xl border border-neutral-800/60 font-sans">
         <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
               <EyeOff className="w-4 h-4 text-orange-500" />
               <div>
                  <p className="text-xs font-semibold text-neutral-200">Face Skin-Tone Protection Mask</p>
                  <p className="text-[10px] text-neutral-500">Ignores face skin-tones to isolate your hand</p>
               </div>
            </div>
            <input 
               type="checkbox"
               checked={excludeFace}
               onChange={(e) => setExcludeFace(e.target.checked)}
               className="w-4 h-4 rounded border-neutral-800 text-cyan-500 focus:ring-cyan-500 accent-cyan-500 cursor-pointer"
            />
         </div>

         {excludeFace && (
            <div className="text-[10px] bg-amber-500/10 text-amber-500 p-2 rounded border border-amber-500/20 flex gap-1.5 items-start">
               <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
               <span>Active: Center-top webcam region is blacklisted. Keep your hand in lower/side quarters or map custom colors.</span>
            </div>
         )}
      </div>

      {/* AI Gravity Snap (Magnetic Targeting Assist) */}
      <div className="space-y-3 bg-neutral-950/40 p-3 rounded-xl border border-neutral-800/60">
         <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
               <Magnet className="w-4 h-4 text-cyan-400 animate-pulse" />
               <div>
                  <p className="text-xs font-semibold text-neutral-200">Gravity Magnetic Snapping</p>
                  <p className="text-[10px] text-neutral-500">Gently pulls cursor onto nearby buttons for easy clicking</p>
               </div>
            </div>
            <input 
               type="checkbox"
               checked={magnetAssist}
               onChange={(e) => {
                  setMagnetAssist(e.target.checked);
                  addLog(e.target.checked ? "Enabled Magnetic targeting gravity assistance." : "Disabled Magnetic targeting assistance.");
               }}
               className="w-4 h-4 rounded border-neutral-800 text-cyan-500 focus:ring-cyan-500 accent-cyan-500 cursor-pointer"
            />
         </div>
      </div>
    </div>
  );
}
