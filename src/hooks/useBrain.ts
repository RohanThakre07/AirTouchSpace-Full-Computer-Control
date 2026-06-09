import { useState, useCallback } from 'react';
import { BrainMessage, BrainSender } from '../types';

interface UseBrainProps {
  addLog: (msg: string) => void;
  sendToBridge?: (action: string, data: any) => void;
  isBridgeConnected?: boolean;
}

export function useBrain({ addLog, sendToBridge, isBridgeConnected }: UseBrainProps) {
  const [brainModel, setBrainModel] = useState<'local-2b' | 'local-4b'>('local-2b');
  const [brainPrompt, setBrainPrompt] = useState('');
  const [brainMessages, setBrainMessages] = useState<BrainMessage[]>([
    { sender: 'brain', text: "Greetings! I am the AirTouch Local Offline Brain. Ask me how to map commands, configure thresholds, automate desktop actions, or configure your tracking environment.", model: "local-2b" }
  ]);
  const [brainLoading, setBrainLoading] = useState(false);
  const [brainError, setBrainError] = useState<string | null>(null);

  const queryBrain = useCallback(async (textPrompt?: string) => {
    const promptToSend = textPrompt || brainPrompt;
    if (!promptToSend.trim()) return;

    setBrainLoading(true);
    setBrainError(null);
    if (!textPrompt) {
      setBrainPrompt('');
    }

    // Append user query
    setBrainMessages(prev => [...prev, { sender: 'user', text: promptToSend }]);

    // Query local bridge over offline websocket if active
    if (isBridgeConnected && sendToBridge) {
      try {
        sendToBridge('query_brain', { prompt: promptToSend });
        addLog(`Query dispatched to local offline Brain.`);
        // If the bridge never responds, a safety timeout clears the loading spinner
        // so the UI is never permanently stuck.
        setTimeout(() => setBrainLoading(false), 30000);
        return;
      } catch (err) {
        addLog(`Bridge send failed, falling back to HTTP brain: ${err}`);
        // Fall through to HTTP fallback
      }
    }

    // Fallback to local offline Express server endpoint
    try {
      const response = await fetch('/api/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptToSend,
          model: brainModel
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Server returned an error');
      }

      setBrainMessages(prev => [...prev, { sender: 'brain', text: data.text || 'No output', model: data.modelUsed }]);
      addLog(`Local Offline response received.`);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to query local offline brain';
      setBrainError(errMsg);
      setBrainMessages(prev => [...prev, { sender: 'brain', text: `⚠️ Offline Error: ${errMsg}` }]);
    } finally {
      setBrainLoading(false);
    }
  }, [brainPrompt, brainModel, isBridgeConnected, sendToBridge, addLog]);

  const receiveBrainResponse = useCallback((text: string) => {
    setBrainMessages(prev => [...prev, { sender: 'brain', text, model: 'local-2b (Offline)' }]);
    setBrainLoading(false);
  }, []);

  const addUserMessage = useCallback((text: string) => {
    setBrainMessages(prev => [...prev, { sender: 'user', text }]);
  }, []);

  return {
    brainModel,
    setBrainModel,
    brainPrompt,
    setBrainPrompt,
    brainMessages,
    brainLoading,
    brainError,
    queryBrain,
    receiveBrainResponse,
    addUserMessage
  };
}
