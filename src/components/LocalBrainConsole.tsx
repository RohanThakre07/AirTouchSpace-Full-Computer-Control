import { FormEvent } from 'react';
import { Brain, RefreshCw, Send } from 'lucide-react';
import { useAirtouch } from '../context/AirtouchContext';

export function LocalBrainConsole() {
  const {
    brainModel,
    setBrainModel,
    brainMessages,
    brainLoading,
    brainPrompt,
    setBrainPrompt,
    queryBrain,
  } = useAirtouch();
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    queryBrain();
  };

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-4 shadow-lg">
      <div className="flex items-center justify-between border-b border-neutral-800/80 pb-3">
         <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-neutral-200">Local AI Brain Assistant</h2>
         </div>
         <select
            value={brainModel}
            onChange={(e) => setBrainModel(e.target.value as any)}
            className="text-[10px] font-mono text-cyan-400 bg-neutral-950 px-2.5 py-1 rounded border border-neutral-800 cursor-pointer outline-none focus:border-cyan-500"
         >
             <option value="local-2b">Local 2B (Offline Engine)</option>
             <option value="local-4b">Local 4B (Offline Engine)</option>
         </select>
      </div>

      {/* Message stream panel */}
      <div className="h-44 overflow-y-auto p-3 bg-neutral-950 rounded-xl border border-neutral-900 space-y-3 flex flex-col scrollbar-thin scrollbar-thumb-neutral-800 select-text">
         {brainMessages.map((msg, idx) => (
            <div key={idx} className={`flex flex-col max-w-[85%] ${msg.sender === 'user' ? 'self-end bg-neutral-800 text-neutral-100 rounded-2xl rounded-tr-sm p-2.5' : 'self-start bg-neutral-900/80 text-cyan-100 rounded-2xl rounded-tl-sm p-2.5 border border-cyan-950/50'}`}>
               {msg.sender === 'brain' && (
                  <span className="text-[9px] text-cyan-500 font-mono tracking-widest uppercase mb-1 font-semibold flex items-center gap-1">
                     <Brain className="w-3 h-3" /> Local AI Intelligence
                  </span>
               )}
               <span className="text-xs font-sans leading-relaxed break-words">{msg.text}</span>
               {msg.model && (
                  <span className="text-[8px] text-neutral-500 text-right mt-1 font-mono uppercase">{msg.model}</span>
               )}
            </div>
         ))}
         {brainLoading && (
            <div className="self-start bg-neutral-900/80 text-cyan-400/80 rounded-2xl rounded-tl-sm p-2.5 border border-cyan-950/50 flex items-center gap-2 text-xs">
               <RefreshCw className="w-3 h-3 animate-spin text-cyan-400" />
                <span>Local AI is thinking...</span>
            </div>
         )}
         {brainMessages.length === 0 && (
            <p className="text-[11px] text-neutral-600 text-center py-6 font-mono">AI Chat console empty. Ask a question below.</p>
         )}
      </div>

      {/* Fast suggestions */}
      <div className="flex flex-wrap gap-1.5">
         <button 
           onClick={() => queryBrain("Explain how to map the airtouch pointer movements smoother using coordinate logs")}
           className="px-2 py-1 bg-neutral-950 hover:bg-neutral-800 rounded-lg text-[9px] font-medium text-neutral-400 hover:text-cyan-400 border border-neutral-900 transition-colors"
         >
           Pointer calibration?
         </button>
         <button 
           onClick={() => queryBrain("Give me complete step by step setup commands to connect the downloaded airtouch_bridge.py python code of Virtual Mouse on macOS and Windows.")}
           className="px-2 py-1 bg-neutral-950 hover:bg-neutral-800 rounded-lg text-[9px] font-medium text-neutral-400 hover:text-cyan-400 border border-neutral-900 transition-colors"
         >
           Local bridge setup?
         </button>
         <button 
           onClick={() => queryBrain("What are the core hands-free coordinates, dwell clicks, and pinch action gestures we can use to map keyboard navigation cleanly")}
           className="px-2 py-1 bg-neutral-950 hover:bg-neutral-800 rounded-lg text-[9px] font-medium text-neutral-400 hover:text-cyan-400 border border-neutral-900 transition-colors"
         >
           Control gestures?
         </button>
      </div>

      {/* TextInput block */}
      <form 
        onSubmit={handleSubmit}
        className="flex gap-2"
      >
         <input
            type="text"
            value={brainPrompt}
            onChange={(e) => setBrainPrompt(e.target.value)}
            placeholder="Configure commands or talk to AI Brain..."
            className="clickable flex-1 text-xs bg-neutral-950 text-neutral-200 placeholder-neutral-600 rounded-xl px-3.5 py-2.5 border border-neutral-800/80 focus:border-cyan-500/80 focus:outline-none transition-colors"
         />
         <button
            type="submit"
            disabled={brainLoading || !brainPrompt.trim()}
            className="clickable px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:bg-neutral-800 disabled:text-neutral-600 text-neutral-950 rounded-xl transition-colors flex items-center justify-center shrink-0 shadow-lg shadow-cyan-500/10"
         >
            <Send className="w-3.5 h-3.5" />
         </button>
      </form>
    </div>
  );
}
