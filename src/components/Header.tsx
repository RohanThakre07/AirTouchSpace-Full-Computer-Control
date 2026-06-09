import { motion } from 'motion/react';
import { Layers } from 'lucide-react';

export function Header() {
  return (
    <header className="flex flex-col items-center text-center space-y-3 max-w-3xl mx-auto">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-semibold border border-cyan-500/20 shadow-[0_0_15px_rgba(6,182,212,0.15)]"
      >
        <Layers className="w-3.5 h-3.5 animate-pulse" />
        <span>Precision AirTouch Studio & Sensors</span>
      </motion.div>
      <h1 className="text-4xl md:text-5xl font-bold text-white tracking-tight leading-tight">
        AirTouch Space
      </h1>
      <p className="text-neutral-400 text-sm md:text-base max-w-2xl">
        Operate the computer cursor completely hands-free! Our AI neural landmark engine delivers full 3D skeletal hand tracking. Switch to Computer Control mode to control the entire desktop via the Python bridge.
      </p>
    </header>
  );
}
