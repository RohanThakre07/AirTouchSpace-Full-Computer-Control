import { useAirtouch } from '../context/AirtouchContext';

export function VirtualCursor() {
  const { dwellClick } = useAirtouch();

  return (
    <div
      id="virtual-cursor"
      className="fixed top-0 left-0 w-8 h-8 pointer-events-none z-[9999] opacity-0 transition-opacity duration-200"
      style={{ transform: 'translate3d(0px, 0px, 0)', willChange: 'transform' }}
    >
      {dwellClick && (
        // The progress ring starts hidden and is shown/hidden by the tracking
        // loop via the inline `display` style on the parent. We deliberately
        // do not set `display: none` here so the JS path is the single source
        // of truth (otherwise the inline style and the React style would
        // fight each other).
        <svg className="absolute -inset-1.5 w-11 h-11 -rotate-90" viewBox="0 0 36 36" style={{ display: 'none' }}>
          <circle cx="18" cy="18" r="16" fill="none" stroke="rgba(6, 182, 212, 0.2)" strokeWidth="2.5" />
          <circle
            id="virtual-cursor-progress"
            cx="18" cy="18" r="16"
            fill="none" stroke="#06b6d4"
            strokeWidth="2.5"
            strokeDasharray="100.5"
            strokeDashoffset="100.5"
            strokeLinecap="round"
          />
        </svg>
      )}
      <div id="virtual-cursor-dot" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-cyan-400 rounded-full shadow-[0_0_15px_rgba(34,211,238,0.7)] border-2 border-white transition-all duration-150"></div>
      <div id="virtual-cursor-ring" className="absolute inset-0 border-2 rounded-full border-cyan-400/20 transition-all duration-300"></div>
    </div>
  );
}
