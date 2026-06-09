import { useState, useCallback } from 'react';

export function useLogs(limit: number = 8) {
  const [logs, setLogs] = useState<string[]>([]);

  const addLog = useCallback((msg: string) => {
    setLogs(prev => {
      if (prev[0] === msg) return prev; // Avoid duplicate spam
      return [msg, ...prev].slice(0, limit);
    });
  }, [limit]);

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  return { logs, addLog, clearLogs };
}
