import { MouseEvent, useState } from 'react';
import { motion } from 'motion/react';
import { Play, Square, Pointer, RefreshCw, Info, Sparkles, Camera, CheckCircle, AlertCircle, Monitor } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

type CameraDiag =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'ok'; label: string; devices: number }
  | { state: 'error'; message: string };

export function TrackingFeed() {
  const {
    videoRef,
    canvasRef,
    status,
    errorMessage,
    isTracking,
    controlMode,
    startTracking: start,
    stopTracking: stop,
    showTooltip,
    setShowTooltip,
    addLog,
  } = useAirtouch();

  const [camDiag, setCamDiag] = useState<CameraDiag>({ state: 'idle' });

  const runCameraDiagnostic = async () => {
    setCamDiag({ state: 'running' });
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCamDiag({ state: 'error', message: 'getUserMedia is not available on this origin. Open the app at http://localhost:3000 or via https://.' });
        return;
      }
      const isSecure = window.isSecureContext ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.protocol === 'https:' ||
        window.location.protocol === 'file:';
      if (!isSecure) {
        setCamDiag({ state: 'error', message: `This page is not a secure context (${window.location.protocol}//${window.location.hostname}). Browsers block camera access outside localhost/HTTPS.` });
        return;
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter(d => d.kind === 'videoinput');
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      const label = track?.label || 'Unknown camera';
      stream.getTracks().forEach(t => t.stop());
      setCamDiag({ state: 'ok', label, devices: cams.length });
      addLog(`Camera diagnostic OK — ${label} (${cams.length} camera(s) detected).`);
    } catch (err: any) {
      const name = err?.name || 'Error';
      const msg = err?.message || String(err);
      let helpful = msg;
      if (name === 'NotAllowedError') {
        helpful = 'Permission was denied. Click the camera icon in the address bar and choose "Allow", then try again. If the toggle is missing, open chrome://settings/content/camera and remove this site from the block list.';
      } else if (name === 'NotFoundError') {
        helpful = 'No webcam detected. Plug one in or check Settings → Privacy → Camera.';
      } else if (name === 'NotReadableError') {
        helpful = 'The webcam is in use by another app. Close it (Zoom, Skype, OBS, etc.) and try again.';
      } else if (name === 'OverconstrainedError') {
        helpful = 'Camera does not support the requested resolution. The app will retry with relaxed constraints — just click Start Camera again.';
      }
      setCamDiag({ state: 'error', message: `${name}: ${helpful}` });
    }
  };
  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl overflow-hidden flex flex-col relative shadow-2xl">
      <div className="p-4 border-b border-neutral-800 bg-neutral-900/50 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5">
            {isTracking ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-neutral-600"></span>
            )}
          </span>
          <span className="text-sm font-semibold tracking-wider uppercase text-neutral-300">
            {status === 'STOPPED' && 'Idle'}
            {status === 'INITIALIZING' && 'Loading Advanced Neural Pose Engine'}
            {status === 'TRACKING_AI' && 'Full Body Reconstruction Active'}
            {status === 'ERROR' && 'Hardware Error'}
          </span>
          {controlMode === 'desktop' && isTracking && (
            <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-400 bg-emerald-950/30 px-2 py-0.5 rounded border border-emerald-800/40 ml-2">
              <Monitor className="w-3 h-3" />
              DESKTOP CONTROL ACTIVE
            </span>
          )}
        </div>
        
        {isTracking && (
          <div className="text-xs px-2.5 py-1 bg-neutral-800 rounded-lg border border-neutral-700/60 font-mono text-cyan-400">
             FPS: ~60 (optimized)
          </div>
        )}
      </div>
      
      <div className="aspect-video bg-black relative flex items-center justify-center overflow-hidden">
        <video 
          ref={videoRef} 
          className="hidden"
          playsInline
          muted
        ></video>
        
        <canvas 
          ref={canvasRef}
          className={`w-full h-full object-cover select-none transition-all duration-300 ${
            isTracking ? 'opacity-100' : 'opacity-20'
          }`}
        ></canvas>
        
        {status === 'STOPPED' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-neutral-950/80 p-8 text-center backdrop-blur-sm z-10 space-y-4">
            <Pointer className="w-12 h-12 text-neutral-600 animate-bounce" />
            <div className="space-y-1.5">
              <h3 className="text-white font-medium text-lg">Webcam Hand-Gestures Engine</h3>
              <p className="text-neutral-400 text-sm max-w-sm">
                Enable computer-vision tracking to operate the mouse cursor inside this sandbox completely hands-free!
              </p>
            </div>
          </div>
        )}
        
        {status === 'INITIALIZING' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-neutral-950/90 p-8 text-center backdrop-blur-md z-10 space-y-4">
            <RefreshCw className="w-10 h-10 text-cyan-400 animate-spin" />
            <div className="space-y-1.5">
              <h3 className="text-white font-medium text-base">Preparing Trackers...</h3>
              <p className="text-neutral-400 text-xs max-w-xs">
                Loading AI models for full skeletal reconstruction.
              </p>
            </div>
          </div>
        )}
        
        {status === 'ERROR' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/45 p-8 text-center backdrop-blur-sm z-10 space-y-3">
            <Info className="w-9 h-9 text-red-500" />
            <div className="space-y-1">
              <p className="text-white font-semibold text-sm">Error</p>
              <p className="text-red-300 text-xs max-w-xs">{errorMessage}</p>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 bg-neutral-900 border-t border-neutral-800 flex items-center justify-between z-20 relative gap-4">
        <div className="flex gap-2">
          <button
            onClick={start}
            disabled={isTracking || status === 'INITIALIZING'}
            className="flex items-center gap-2 px-6 py-3 bg-cyan-500 hover:bg-cyan-400 disabled:bg-neutral-800 disabled:text-neutral-600 text-neutral-950 font-semibold rounded-xl transition-all active:scale-95 disabled:pointer-events-none text-xs md:text-sm shadow-lg shadow-cyan-500/20"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Start Camera
          </button>
          <button
            onClick={stop}
            disabled={status === 'STOPPED'}
            className="flex items-center gap-2 px-6 py-3 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 text-white font-medium rounded-xl transition-all active:scale-95 disabled:pointer-events-none text-xs md:text-sm"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop
          </button>
        </div>

        <div className="flex flex-col items-end gap-1">
          <button
            onClick={runCameraDiagnostic}
            disabled={camDiag.state === 'running'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-neutral-800/60 hover:bg-neutral-800 text-[10px] text-neutral-300 hover:text-cyan-400 rounded-lg font-mono uppercase tracking-wider transition disabled:opacity-50"
            title="Verify your webcam is accessible before starting tracking"
          >
            {camDiag.state === 'running' ? <RefreshCw className="w-3 h-3 animate-spin" /> :
             camDiag.state === 'ok' ? <CheckCircle className="w-3 h-3 text-emerald-400" /> :
             camDiag.state === 'error' ? <AlertCircle className="w-3 h-3 text-amber-400" /> :
             <Camera className="w-3 h-3" />}
            {camDiag.state === 'idle' && 'Test Camera'}
            {camDiag.state === 'running' && 'Testing…'}
            {camDiag.state === 'ok' && 'Camera OK'}
            {camDiag.state === 'error' && 'Camera Issue'}
          </button>
          {camDiag.state === 'ok' && (
            <span className="text-[9px] text-emerald-400/80 font-mono max-w-[14rem] text-right truncate">{camDiag.label}</span>
          )}
          {camDiag.state === 'error' && (
            <span className="text-[9px] text-amber-300/90 font-mono max-w-[18rem] text-right leading-tight">{camDiag.message}</span>
          )}
        </div>
      </div>

      {isTracking && showTooltip && (
        <motion.div
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3.5 bg-cyan-950/25 border border-cyan-800/30 text-xs text-cyan-300 relative border-t border-b-none"
        >
          <Sparkles className="w-4 h-4 shrink-0 mt-0.5 inline-block mr-2" />
          <span className="font-semibold">
            {controlMode === 'desktop' ? 'Desktop Computer Control Active!' : 'AI Hand Recognition Active'}
          </span>
          <p className="mt-1 leading-relaxed text-neutral-400">
            {controlMode === 'desktop'
              ? 'Your hand gestures are now controlling the entire computer desktop via the Python bridge. Move your hand to move the cursor, pinch to click, and use gestures for scroll and zoom.'
              : 'The system is now reconstructing your full 3D skeletal structure. Control the cursor with your Index Finger and Pinch to click. Switch to "Computer Control" to control the desktop.'}
          </p>
          <button onClick={() => setShowTooltip(false)} className="absolute top-2 right-2 text-cyan-400/50 hover:text-cyan-300 font-mono text-xs px-1">×</button>
        </motion.div>
      )}
    </div>
  );
}
