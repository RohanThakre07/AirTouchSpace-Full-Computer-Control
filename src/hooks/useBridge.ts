import { useState, useCallback, useRef, useEffect } from 'react';
import { PYTHON_BRIDGE_CODE } from '../data/pythonBridge';

export type BridgeStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED';
export type OSPermissionStatus = 'PENDING' | 'GRANTED' | 'DENIED' | 'UNKNOWN';

export type BridgeProcessStatus = 'unknown' | 'stopped' | 'starting' | 'running' | 'error';

interface UseBridgeProps {
  addLog: (msg: string) => void;
  onBrainResponse?: (text: string) => void;
}

export function useBridge({ addLog, onBrainResponse }: UseBridgeProps) {
  const [bridgeActive, setBridgeActive] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>('DISCONNECTED');
  const [socketOpen, setSocketOpen] = useState(false);
  const [osPermissionStatus, setOsPermissionStatus] = useState<OSPermissionStatus>('PENDING');
  const [osPermissionOS, setOsPermissionOS] = useState<string>('');
  const [osPermissionDetail, setOsPermissionDetail] = useState<string>('');
  const [bridgeProcessStatus, setBridgeProcessStatus] = useState<BridgeProcessStatus>('unknown');
  const [bridgeProcessLog, setBridgeProcessLog] = useState<string[]>([]);
  const [pythonInfo, setPythonInfo] = useState<{ available: boolean; version?: string; command?: string }>({ available: false });

  const wsRef = useRef<WebSocket | null>(null);

  const connectBridge = useCallback(() => {
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
      wsRef.current = null;
    }
    setBridgeStatus('CONNECTING');
    setSocketOpen(false);
    addLog('Connecting to local laptop bridge...');

    let currentPort = 8000;
    const maxPort = 8019;
    let didConnect = false;
    let socket: WebSocket | null = null;

    const attemptConnection = (port: number) => {
      if (port > maxPort) {
        addLog('Local bridge unreachable on all expected ports (8000-8019).');
        setBridgeStatus('DISCONNECTED');
        setSocketOpen(false);
        return;
      }

      try {
        socket = new WebSocket(`ws://localhost:${port}`);
      } catch (err) {
        addLog(`Failed to construct WebSocket on port ${port}: ${err}`);
        attemptConnection(port + 1);
        return;
      }

      wsRef.current = socket;

      socket.onopen = () => {
        didConnect = true;
        setBridgeStatus('CONNECTED');
        setSocketOpen(true);
        addLog(`Laptop Desktop controller: CONNECTED on port ${port}!`);
        try {
          socket.send(JSON.stringify({ action: 'check_permissions' }));
        } catch (e) {}
      };

      socket.onclose = () => {
        if (!didConnect) {
          attemptConnection(port + 1);
        } else {
          setBridgeStatus('DISCONNECTED');
          setSocketOpen(false);
          addLog(`Laptop Desktop controller: Disconnected from port ${port}.`);
        }
      };

      socket.onerror = () => {
        if (!didConnect) {
          // onerror followed by onclose — will try next port
        } else {
          setBridgeStatus('DISCONNECTED');
          setSocketOpen(false);
          setOsPermissionStatus('PENDING');
        }
      };

      socket.onmessage = (event) => {
        try {
          const resp = JSON.parse(event.data);
          if (resp.type === 'brain_response') {
            onBrainResponse?.(resp.text);
            addLog('Offline AI response received from local bridge.');
          } else if (resp.type === 'permission_status') {
            setOsPermissionStatus(resp.status);
            setOsPermissionDetail(resp.detail);
            setOsPermissionOS(resp.os);
            if (resp.status === 'GRANTED') {
              addLog(`OS Controller Permissions Verified: SUCCESSFUL (${resp.os})`);
            } else {
              addLog(`OS Controller Permissions Alert: REQUEST OUTSTANDING (${resp.detail})`);
            }
          }
        } catch (e) {
          console.error("Local bridge message error:", e);
        }
      };
    };

    attemptConnection(currentPort);
  }, [addLog, onBrainResponse]);

  const disconnectBridge = useCallback(() => {
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
      wsRef.current = null;
    }
    setBridgeStatus('DISCONNECTED');
    setSocketOpen(false);
    setOsPermissionStatus('PENDING');
    addLog('Laptop Desktop controller closed.');
  }, [addLog]);

  const triggerVerifyPermissions = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'check_permissions' }));
      addLog('Verifying global mouse injection permission status offline...');
    } else {
      addLog('Local Bridge not connected. Please enable control first.');
    }
  }, [addLog]);

  const sendAction = useCallback((action: string, data: any = {}) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action, ...data }));
    }
  }, []);

  useEffect(() => {
    if (bridgeActive) {
      connectBridge();
    } else {
      disconnectBridge();
    }
    return () => {
      if (wsRef.current) {
        try { wsRef.current.close(); } catch {}
        wsRef.current = null;
      }
    };
    // We intentionally only react to `bridgeActive` toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeActive]);

  const downloadPythonBridge = () => {
    try {
      const blob = new Blob([PYTHON_BRIDGE_CODE], { type: 'text/plain;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'airtouch_bridge.py';
      link.click();
      addLog('Downloaded airtouch_bridge.py to local folders!');
    } catch (err) {
      console.error("Download bridge error:", err);
      addLog('Error generating download for airtouch_bridge.py.');
    }
  };

  // -------------------------------------------------------------------------
  // Integrated bridge launcher — talks to the Express server which spawns
  // Python as a child process. Avoids requiring the user to open a terminal.
  // -------------------------------------------------------------------------
  const checkPython = useCallback(async () => {
    try {
      const r = await fetch('/api/bridge/python');
      const data = await r.json();
      setPythonInfo(data);
      addLog(data.available
        ? `Python detected: ${data.version} (${data.command})`
        : `Python not found on PATH. ${data.detail || 'Install Python 3 and restart the server.'}`);
      return data;
    } catch (err) {
      addLog('Could not reach server to check Python availability.');
      return { available: false } as any;
    }
  }, [addLog]);

  const refreshBridgeStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/bridge/status');
      const data = await r.json();
      setBridgeProcessStatus(data.status);
      if (Array.isArray(data.logTail)) setBridgeProcessLog(data.logTail);
      return data;
    } catch (err) {
      // server may be down
      return null;
    }
  }, []);

  const launchBridge = useCallback(async () => {
    setBridgeProcessStatus('starting');
    addLog('Launching local Python bridge (airtouch_bridge.py)...');
    try {
      const r = await fetch('/api/bridge/start', { method: 'POST' });
      const data = await r.json();
      if (!r.ok || data.error) {
        setBridgeProcessStatus('error');
        addLog(`Bridge start failed: ${data.error || 'Unknown error'}`);
        return false;
      }
      setBridgeProcessStatus('running');
      addLog(`Bridge launched. PID ${data.pid}.`);
      return true;
    } catch (err) {
      setBridgeProcessStatus('error');
      addLog(`Bridge start failed: ${err}`);
      return false;
    }
  }, [addLog]);

  const stopBridge = useCallback(async () => {
    addLog('Stopping local Python bridge...');
    try {
      const r = await fetch('/api/bridge/stop', { method: 'POST' });
      const data = await r.json();
      setBridgeProcessStatus(data.status || 'stopped');
      addLog('Bridge stopped.');
      return true;
    } catch (err) {
      addLog(`Bridge stop failed: ${err}`);
      return false;
    }
  }, [addLog]);

  return {
    bridgeActive,
    setBridgeActive,
    bridgeStatus,
    socketOpen,
    osPermissionStatus,
    osPermissionOS,
    osPermissionDetail,
    triggerVerifyPermissions,
    sendAction,
    downloadPythonBridge,
    isSocketOpen: socketOpen,
    bridgeProcessStatus,
    bridgeProcessLog,
    pythonInfo,
    checkPython,
    refreshBridgeStatus,
    launchBridge,
    stopBridge
  };
}
