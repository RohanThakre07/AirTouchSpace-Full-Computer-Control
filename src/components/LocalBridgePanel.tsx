import { Monitor, ShieldAlert, CheckCircle, AlertTriangle, RefreshCw, Terminal, Download, Power, Play, Square, Cpu } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

export function LocalBridgePanel() {
  const {
    bridgeStatus,
    bridgeActive,
    setBridgeActive,
    downloadPythonBridge,
    osPermissionStatus,
    osPermissionOS,
    osPermissionDetail,
    triggerVerifyPermissions,
    bridgeProcessStatus,
    bridgeProcessLog,
    pythonInfo,
    checkPython,
    refreshBridgeStatus,
    launchBridge,
    stopBridge,
    addLog
  } = useAirtouch();

  const processRunning = bridgeProcessStatus === 'running';
  const processStarting = bridgeProcessStatus === 'starting';

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-4 shadow-lg">
      <div className="flex items-center justify-between border-b border-neutral-800/80 pb-3">
         <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-neutral-200">Laptop Desktop OS Bridge</h2>
         </div>
         <span className="text-[10px] font-mono text-emerald-500 uppercase tracking-widest bg-emerald-950/30 px-2 py-0.5 rounded border border-emerald-800/40">Real-time OS</span>
      </div>

      {/* Active telemetry status tracker */}
      <div className="p-3 bg-neutral-950 rounded-xl border border-neutral-800/80 flex items-center justify-between">
         <div className="space-y-0.5">
            <span className="text-[10px] text-neutral-500 block uppercase tracking-wider font-mono">WebSocket bridge:</span>
            <div className="flex items-center gap-1.5">
               <span className="relative flex h-2 w-2">
                 {bridgeStatus === 'CONNECTED' && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>}
                 <span className={`relative inline-flex rounded-full h-2 w-2 ${
                   bridgeStatus === 'CONNECTED' ? 'bg-emerald-500' :
                   bridgeStatus === 'CONNECTING' ? 'bg-amber-500 animate-pulse' : 'bg-neutral-600'
                 }`}></span>
               </span>
               <span className="text-xs font-semibold text-neutral-300">
                  {bridgeStatus === 'DISCONNECTED' && 'Disconnected (Offline)'}
                  {bridgeStatus === 'CONNECTING' && 'Searching local port 8000...'}
                  {bridgeStatus === 'CONNECTED' && 'Connected (Controlling Desktop!)'}
               </span>
            </div>
         </div>

         {/* Activation switch — when toggled on, auto-launches the Python bridge
             if it isn't already running, then connects the WebSocket. */}
         <button
            onClick={async () => {
               if (bridgeActive) {
                  setBridgeActive(false);
                  return;
               }
               // If the Python process isn't running, try to start it.
               // (refreshBridgeStatus is the single source of truth.)
               let status = bridgeProcessStatus;
               if (status === 'unknown' || status === 'stopped' || status === 'error') {
                  addLog('Bridge not running — attempting to launch…');
                  const ok = await launchBridge();
                  if (!ok) {
                     addLog('Could not auto-launch the bridge. Use the "Launch Bridge" button below for details.');
                  }
                  await refreshBridgeStatus();
                  status = bridgeProcessStatus;
                  // Give Python a moment to bind port 8000.
                  if (status === 'starting' || status === 'running') {
                     await new Promise(r => setTimeout(r, 1200));
                     await refreshBridgeStatus();
                  }
               }
               // Always flip the WebSocket switch — the connection will succeed
               // once the Python bridge is up.
               setBridgeActive(true);
            }}
            className={`clickable px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${
              bridgeActive
                ? 'bg-emerald-500 hover:bg-emerald-400 text-neutral-950 shadow-inner'
                : 'bg-neutral-800 hover:bg-neutral-750 text-neutral-300'
            }`}
         >
            {bridgeActive ? 'Connected ✓' : 'Enable Control'}
         </button>
      </div>

      <div className="space-y-3">
         {/* Integrated bridge launcher — spawns Python from the dev server. */}
         <div className="bg-neutral-950 p-3.5 rounded-xl border border-neutral-800/80 space-y-3">
            <div className="flex items-center justify-between">
               <div className="flex items-center gap-1.5">
                  <Cpu className={`w-3.5 h-3.5 ${processRunning ? 'text-emerald-400' : processStarting ? 'text-amber-400' : bridgeProcessStatus === 'error' ? 'text-red-400' : 'text-neutral-500'}`} />
                  <span className="text-[11px] font-semibold text-neutral-200">One-Click Python Bridge</span>
               </div>
               <span className={`text-[9px] px-2 py-0.5 rounded-full font-mono uppercase font-bold tracking-wide border ${
                  processRunning ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/20' :
                  processStarting ? 'bg-amber-950/40 text-amber-400 border-amber-800/20 animate-pulse' :
                  bridgeProcessStatus === 'error' ? 'bg-red-950/40 text-red-400 border-red-800/20' :
                  'bg-neutral-900 text-neutral-500 border-neutral-800'
               }`}>
                  {bridgeProcessStatus === 'unknown' && 'NOT CHECKED'}
                  {bridgeProcessStatus === 'stopped' && 'STOPPED'}
                  {bridgeProcessStatus === 'starting' && 'STARTING…'}
                  {bridgeProcessStatus === 'running' && 'RUNNING'}
                  {bridgeProcessStatus === 'error' && 'ERROR'}
               </span>
            </div>

            <div className="flex gap-2">
               <button
                  onClick={async () => {
                     await checkPython();
                     await refreshBridgeStatus();
                  }}
                  className="clickable flex-1 py-2 px-3 bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-[11px] text-neutral-200 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition"
               >
                  <RefreshCw className="w-3 h-3 text-cyan-400" />
                  Detect Python
               </button>
               {!processRunning ? (
                  <button
                     onClick={async () => {
                        // Ensure we know if Python is available; if not, surface a hint.
                        let info = pythonInfo;
                        if (!info || !info.available) {
                           info = await checkPython();
                        }
                        if (info && !info.available) {
                           addLog('Cannot launch: Python 3 is not on PATH. Install from python.org and restart the dev server.');
                           return;
                        }
                        await launchBridge();
                        // Give the bridge a moment to start its WebSocket, then refresh.
                        setTimeout(refreshBridgeStatus, 1500);
                     }}
                     disabled={processStarting}
                     className="clickable flex-1 py-2 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50 text-[11px]"
                  >
                     <Play className="w-3 h-3" />
                     {processStarting ? 'Launching…' : 'Launch Bridge'}
                  </button>
               ) : (
                  <button
                     onClick={async () => { await stopBridge(); await refreshBridgeStatus(); }}
                     className="clickable flex-1 py-2 px-3 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition text-[11px]"
                  >
                     <Square className="w-3 h-3" />
                     Stop Bridge
                  </button>
               )}
            </div>

            {pythonInfo && pythonInfo.version && (
               <p className="text-[10px] text-neutral-500 font-mono">
                  Python: {pythonInfo.version} ({pythonInfo.command})
               </p>
            )}

            {bridgeProcessLog.length > 0 && (
               <details className="text-[10px] font-mono text-neutral-500">
                  <summary className="cursor-pointer hover:text-neutral-300">Bridge log (last {bridgeProcessLog.length} lines)</summary>
                  <pre className="mt-2 p-2 bg-black/40 rounded border border-neutral-800/60 max-h-32 overflow-y-auto whitespace-pre-wrap break-words">
{bridgeProcessLog.join('\n')}
                  </pre>
               </details>
            )}
         </div>

         <button
           onClick={downloadPythonBridge}
           className="clickable w-full py-2.5 px-4 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/20 text-emerald-400 rounded-xl font-semibold flex items-center justify-center gap-2 text-xs transition duration-200"
         >
           <Download className="w-3.5 h-3.5" />
           Download Python Control Agent (.py)
         </button>

         {/* Dynamic Hardware/OS Mouse Control Permissions Status Indicator */}
         <div className="bg-neutral-950 p-3.5 rounded-xl border border-neutral-850/80 space-y-3">
            <div className="flex items-center justify-between">
               <div className="flex items-center gap-1.5">
                  <ShieldAlert className={`w-3.5 h-3.5 ${osPermissionStatus === 'GRANTED' ? 'text-emerald-400' : osPermissionStatus === 'DENIED' ? 'text-amber-400 animate-pulse' : 'text-neutral-500'}`} />
                  <span className="text-[11px] font-semibold text-neutral-200">OS Mouse Permissions Check</span>
               </div>
               <span className={`text-[9px] px-2 py-0.5 rounded-full font-mono uppercase font-bold tracking-wide ${
                  osPermissionStatus === 'GRANTED' ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-800/20' :
                  osPermissionStatus === 'DENIED' ? 'bg-amber-950/40 text-amber-400 border border-amber-800/20 animate-pulse' :
                  'bg-neutral-900 text-neutral-500 border border-neutral-850'
               }`}>
                  {osPermissionStatus === 'PENDING' && bridgeStatus === 'CONNECTED' ? 'ANALYZING...' : osPermissionStatus}
               </span>
            </div>

            <div className="text-[10px] leading-relaxed text-neutral-400">
               {osPermissionStatus === 'GRANTED' ? (
                  <div className="flex items-start gap-1.5 text-emerald-300 bg-emerald-950/10 p-2 rounded-lg border border-emerald-900/30">
                     <CheckCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-400" />
                     <p className="flex-1">System Authorized. The Python controller has successfully acquired cursor pointer controls on {osPermissionOS || 'your computer'}!</p>
                  </div>
               ) : osPermissionStatus === 'DENIED' ? (
                  <div className="space-y-2 bg-amber-950/10 p-2.5 rounded-lg border border-amber-950/20 text-amber-200/90">
                     <div className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-400" />
                        <p className="font-semibold text-amber-300">Accessibility / Pointer API Blocked</p>
                     </div>
                     <p className="text-neutral-400 text-[10px] leading-normal pl-5">
                        Your laptop OS is blocking synthetic events. Follow the Platform instructions below to permit active Mouse coordination.
                     </p>
                  </div>
               ) : (
                  <p className="text-[10px] text-neutral-500 leading-normal bg-neutral-900/50 p-2 rounded-lg border border-neutral-850/45">
                     Please launch <code>airtouch_bridge.py</code> and click <strong>Enable Control</strong>. The bridge will instantly test system credentials.
                  </p>
               )}
            </div>

            {bridgeStatus === 'CONNECTED' && (
               <button
                  onClick={triggerVerifyPermissions}
                  className="clickable w-full py-1.5 px-2 bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-[10px] text-neutral-200 rounded font-semibold flex items-center justify-center gap-1 transition"
               >
                  <RefreshCw className="w-3 h-3 text-cyan-400" />
                  Rerun Device Diagnostics
               </button>
            )}
         </div>

         <div className="p-3 bg-neutral-950/50 rounded-xl border border-neutral-900 text-[10px] text-neutral-400 space-y-2 font-sans leading-normal">
            <p className="font-semibold text-neutral-300 flex items-center gap-1">
               <Terminal className="w-3 h-3 text-emerald-400" /> How to install & grant system permissions:
            </p>
            <ol className="list-decimal list-inside space-y-1">
               <li>Click <strong className="text-emerald-400">Launch Bridge</strong> above for a one-click start (requires Python 3 on PATH).</li>
               <li>Or download <code>airtouch_bridge.py</code>, then run <code className="text-neutral-200 px-1 py-0.5 bg-neutral-900 rounded font-mono">pip install pyautogui websockets</code> and <code className="text-neutral-200 px-1 py-0.5 bg-neutral-900 rounded font-mono">python airtouch_bridge.py</code>.</li>
               <li>Click <strong>Enable Control</strong> to connect AirTouch to the bridge.</li>
            </ol>

            {/* Guided platform-specific OS accessibility instructions */}
            <div className="border-t border-neutral-850/60 pt-2.5 mt-2 space-y-2">
               <p className="font-semibold text-neutral-300 text-[9px] uppercase tracking-wider text-cyan-400">Platform-specific OS Permission Setup:</p>

               <div className="space-y-2.5 text-[9.5px]">
                  <div className="p-2 bg-neutral-950/80 rounded border border-neutral-850/60">
                     <p className="font-medium text-emerald-400 mb-0.5">🍏 macOS (Accessibility Toggle Required):</p>
                     <p className="text-neutral-400 leading-normal">
                        Apple gates automation events. Open <strong>System Settings ➔ Privacy & Security ➔ Accessibility</strong>. Add your active terminal emulator (e.g. Terminal, iTerm2) or code workspace (e.g. VS Code, Cursor) and turn its toggle to <strong>ON</strong>.
                     </p>
                  </div>

                  <div className="p-2 bg-neutral-950/80 rounded border border-neutral-850/60">
                     <p className="font-medium text-cyan-400 mb-0.5">🪟 Windows (elevated Admin Command Prompts):</p>
                     <p className="text-neutral-400 leading-normal">
                        When controlling high-integrity apps (like Task Manager, Registry Editor), right-click your terminal application and select <strong>"Run as Administrator"</strong> before executing the bridge agent.
                     </p>
                  </div>

                  <div className="p-2 bg-neutral-950/80 rounded border border-neutral-850/60">
                     <p className="font-medium text-amber-500 mb-0.5">🐧 Linux (X11 Desktop Session):</p>
                     <p className="text-neutral-400 leading-normal">
                        Wayland security isolates separate app coordinate spaces. Ensure you are signed in using an <strong>X11/Xorg</strong> session for full PyAutoGUI mouse pointer control.
                     </p>
                  </div>
               </div>
            </div>
         </div>
      </div>
    </div>
  );
}
