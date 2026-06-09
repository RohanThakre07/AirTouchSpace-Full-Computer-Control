import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useLogs } from './useLogs';
import { useBridge } from './useBridge';
import { useBrain } from './useBrain';
import { useHandTracking } from './useHandTracking';
import { ControlMode, Position } from '../types';
import {
  nativeMouseMove,
  nativeMouseClick,
  nativeMouseScroll,
} from '../utils/nativeBridge';

export function useAirtouchApp() {
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [bgColor, setBgColor] = useState('#0d1117');
  const [showTooltip, setShowTooltip] = useState(true);

  // Ref to break circular dependency: tracking needs callbacks, callbacks
  // need tracking.controlMode. We update this ref after tracking is created.
  const controlModeRef = useRef<ControlMode>('app');

  const { logs, addLog } = useLogs(12);

  // Brain is created first so receiveBrainResponse is available for the bridge callback
  // (avoids any temporal-dead-zone style fragility with closure capture).
  const {
    brainModel, setBrainModel, brainPrompt, setBrainPrompt,
    brainMessages, brainLoading, queryBrain, receiveBrainResponse, addUserMessage
  } = useBrain({
    addLog,
    isBridgeConnected: false, // updated after we have the bridge below
    sendToBridge: undefined
  });

  // Forward brain responses from the bridge to the brain hook.
  const handleBrainResponse = useCallback(
    (text: string) => receiveBrainResponse(text),
    [receiveBrainResponse]
  );

  const {
    bridgeActive, setBridgeActive, bridgeStatus, socketOpen,
    osPermissionStatus, osPermissionOS, osPermissionDetail,
    triggerVerifyPermissions, sendAction, downloadPythonBridge,
    bridgeProcessStatus, bridgeProcessLog, pythonInfo,
    checkPython, refreshBridgeStatus, launchBridge, stopBridge
  } = useBridge({ addLog, onBrainResponse: handleBrainResponse });

  // Bridge-aware brain query: when the Python bridge is connected, send the
  // query over the websocket; otherwise fall back to the HTTP brain endpoint.
  // The brain hook's `queryBrain` was created before the bridge was wired, so
  // we don't depend on its bridge-detection — we handle the dispatch here.
  const queryBrainWithBridge = useCallback(
    async (text?: string) => {
      const promptToSend = text ?? brainPrompt;
      if (!promptToSend.trim()) return;
      if (socketOpen) {
        // Append the user message optimistically; the model reply will arrive
        // via the bridge's `brain_response` message and `receiveBrainResponse`
        // will append it. We do not call useBrain's queryBrain because it has
        // stale bridge references and would either no-op or double-send.
        if (!text) setBrainPrompt('');
        addUserMessage(promptToSend);
        sendAction('query_brain', { prompt: promptToSend });
        addLog('Query dispatched to local offline Brain.');
        return;
      }
      // HTTP fallback (no bridge)
      await queryBrain(text);
    },
    [addLog, brainPrompt, queryBrain, sendAction, socketOpen, setBrainPrompt, addUserMessage]
  );

  const handleCursorMove = useCallback((pos: Position, normPos?: Position, gestureInfo?: { isPinching: boolean; isScrolling: boolean; isZooming: boolean }) => {
    const cursor = document.getElementById('virtual-cursor');
    if (cursor) {
      cursor.style.transform = `translate3d(${pos.x - 16}px, ${pos.y - 16}px, 0)`;
      cursor.style.opacity = '1';

      const innerDot = document.getElementById('virtual-cursor-dot');
      const outerRing = document.getElementById('virtual-cursor-ring');

      if (innerDot && outerRing) {
        if (gestureInfo?.isPinching) {
          innerDot.style.transform = 'translate3d(-50%, -50%, 0) scale(0.6)';
          innerDot.style.backgroundColor = '#ef4444'; // Red click state
          innerDot.style.boxShadow = '0 0 25px rgba(239, 68, 68, 0.9)';
          outerRing.style.transform = 'scale(0.5)';
          outerRing.style.borderColor = 'rgba(239, 68, 68, 0.5)';
        } else if (gestureInfo?.isScrolling) {
          innerDot.style.transform = 'translate3d(-50%, -50%, 0) scale(1.15)';
          innerDot.style.backgroundColor = '#c084fc'; // Purple scroll state
          innerDot.style.boxShadow = '0 0 20px rgba(192, 132, 252, 0.8)';
          outerRing.style.transform = 'scale(1.4)';
          outerRing.style.borderColor = 'rgba(192, 132, 252, 0.4)';
        } else if (gestureInfo?.isZooming) {
          innerDot.style.transform = 'translate3d(-50%, -50%, 0) scale(1.15)';
          innerDot.style.backgroundColor = '#fbbf24'; // Yellow zoom state
          innerDot.style.boxShadow = '0 0 20px rgba(251, 191, 36, 0.8)';
          outerRing.style.transform = 'scale(1.4)';
          outerRing.style.borderColor = 'rgba(251, 191, 36, 0.4)';
        } else {
          innerDot.style.transform = 'translate3d(-50%, -50%, 0) scale(1.0)';
          innerDot.style.backgroundColor = '#22d3ee'; // Default cyan
          innerDot.style.boxShadow = '0 0 15px rgba(34, 211, 238, 0.7)';
          outerRing.style.transform = 'scale(1.0)';
          outerRing.style.borderColor = 'rgba(34, 211, 238, 0.2)';
        }
      }
    }
    if (normPos && controlModeRef.current === 'desktop') {
      if (!nativeMouseMove(normPos.x, normPos.y)) {
        if (socketOpen) sendAction('move', { x: normPos.x, y: normPos.y });
      }
    }
  }, [socketOpen, sendAction]);

  const handleCursorClick = useCallback((pos: Position) => {
    if (controlModeRef.current === 'desktop') {
      const nativeOk = nativeMouseClick('left');
      if (!nativeOk && socketOpen) {
        sendAction('click', { button: 'left' });
        addLog(`Click action dispatched!`);
      }
      return; // desktop mode: OS click only, no WebView DOM click
    }

    const target = document.elementsFromPoint(pos.x, pos.y).find(el =>
        ['BUTTON', 'INPUT', 'A'].includes(el.tagName) || el.className.includes('clickable')
    ) as HTMLElement;

    if (target) {
        target.style.outline = '3.5px solid #10b981';
        setTimeout(() => { target.style.outline = ''; }, 320);
        target.click();
    }
  }, [addLog, socketOpen, sendAction]);

  const handleScroll = useCallback((dy: number, dx: number) => {
    if (controlModeRef.current !== 'desktop') {
      window.scrollBy({ top: dy / 4.5, left: dx / 4.5, behavior: 'auto' });
    }
    if (!nativeMouseScroll(dy, dx)) {
      if (socketOpen) sendAction('scroll', { dy, dx });
    }
  }, [socketOpen, sendAction]);

  const handleZoom = useCallback((factor: number) => {
    setZoomFactor(p => Math.max(0.5, Math.min(3.0, p * factor)));
    if (socketOpen) sendAction('zoom', { zoom: factor });
  }, [socketOpen, sendAction]);

  const tracking = useHandTracking({
    onCursorMove: handleCursorMove,
    onClick: handleCursorClick,
    onScroll: handleScroll,
    onZoom: handleZoom
  });

  const isTracking = tracking.status === 'TRACKING_AI';

  // Sync the ref after tracking is created so callbacks (which close over
  // controlModeRef) always see the latest controlMode value.
  useEffect(() => {
    controlModeRef.current = tracking.controlMode;
  }, [tracking.controlMode]);

  // Poll the bridge process status so the UI updates without a manual refresh.
  useEffect(() => {
    refreshBridgeStatus();
  }, [refreshBridgeStatus]);

  const result = useMemo(() => ({
    // Tracking
    ...tracking,
    isTracking,
    // Alias the tracking start/stop into the names TrackingFeed expects
    // (useHandTracking exposes them as `start`/`stop`; the UI destructures
    // them as `startTracking`/`stopTracking` from the context).
    startTracking: tracking.start,
    stopTracking: tracking.stop,
    // Settings from useTrackingSettings (via ...tracking)
    // Logs / brain
    logs,
    addLog,
    brainMessages,
    brainLoading,
    brainPrompt,
    setBrainPrompt,
    queryBrain: queryBrainWithBridge,
    brainModel,
    setBrainModel,
    // Bridge
    bridgeActive,
    setBridgeActive,
    bridgeStatus,
    socketOpen,
    osPermissionStatus,
    osPermissionOS,
    osPermissionDetail,
    triggerVerifyPermissions,
    downloadPythonBridge,
    bridgeProcessStatus,
    bridgeProcessLog,
    pythonInfo,
    checkPython,
    refreshBridgeStatus,
    launchBridge,
    stopBridge,
    // UI
    zoomFactor,
    setZoomFactor,
    bgColor,
    setBgColor,
    showTooltip,
    setShowTooltip
  }), [
    tracking, isTracking, logs, addLog,
    brainMessages, brainLoading, brainPrompt, setBrainPrompt,
    queryBrainWithBridge, brainModel, setBrainModel,
    bridgeActive, setBridgeActive, bridgeStatus, socketOpen,
    osPermissionStatus, osPermissionOS, osPermissionDetail,
    triggerVerifyPermissions, downloadPythonBridge,
    bridgeProcessStatus, bridgeProcessLog, pythonInfo,
    checkPython, refreshBridgeStatus, launchBridge, stopBridge,
    zoomFactor, setZoomFactor, bgColor, setBgColor,
    showTooltip, setShowTooltip,
    // tracking.start and tracking.stop are already part of `tracking`, so
    // listing `tracking` covers them — no extra deps needed.
  ]);

  return result;
}
