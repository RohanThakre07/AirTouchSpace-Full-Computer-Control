import { Position, GestureStatus } from '../../types';

// State container for gesture tracking history and states
export interface GestureEngineState {
  gestureState: GestureStatus;
  pinchStartTime: number;
  cooldownStartTime: number;
  prevScrollY: number | null;
  prevScrollX: number | null;
  prevZoomY: number | null;
  isScrollingActive: boolean;
  isZoomingActive: boolean;
}

export function createInitialGestureState(): GestureEngineState {
  return {
    gestureState: 'TRACKING',
    pinchStartTime: 0,
    cooldownStartTime: 0,
    prevScrollY: null,
    prevScrollX: null,
    prevZoomY: null,
    isScrollingActive: false,
    isZoomingActive: false,
  };
}

export interface DetectGesturesOptions {
  hand: any[];
  handSize: number;
  palmLength: number;
  pinchThreshold: number;
  dwellClick: boolean;
  currentTime: number;
  onClick: (pos: Position) => void;
  onScroll: ((deltaY: number, deltaX: number) => void) | undefined;
  onZoom: ((zoomFactor: number) => void) | undefined;
  finalCursorPos: Position;
  dwellProgressUpdater: (progress: number) => void;
  lastDwellPos: Position | null;
  dwellStart: number;
  onDwellStateChange: (pos: Position | null, startTime: number) => void;
  addLog: (msg: string) => void;
  dwellDurationMs?: number;
}

/**
 * Executes AI hand tracking gesture pipeline
 */
export function processAIGestures(
  state: GestureEngineState,
  options: DetectGesturesOptions
) {
  const {
    hand,
    handSize,
    palmLength,
    pinchThreshold,
    dwellClick,
    currentTime,
    onClick,
    onScroll,
    onZoom,
    finalCursorPos,
    dwellProgressUpdater,
    lastDwellPos,
    dwellStart,
    onDwellStateChange,
    addLog,
    dwellDurationMs,
  } = options;

  if (!hand || hand.length === 0) {
    if (state.gestureState === 'PINCH_CANDIDATE') {
      state.gestureState = 'TRACKING';
    }
    return;
  }

  const thumbTip = hand[4];
  const thumbIP = hand[3] || thumbTip;
  const thumbMCP = hand[2] || thumbIP;

  const indexTip = hand[8];
  const indexDIP = hand[7] || indexTip;
  const indexPIP = hand[6] || indexDIP;

  const middleTip = hand[12];
  const middleDIP = hand[11] || middleTip;
  const middlePIP = hand[10] || middleDIP;

  const wrist = hand[0];

  // 1. PINCH DISTANCE CALCULATION (High Precision Fingertip & Nail Track)
  const tipToTipDist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
  const pinchRatio = handSize > 0.01 ? tipToTipDist / handSize : 1.0;

  // 2. SCROLL & ZOOM RATIOS
  const tipToTipScrollDist = middleTip ? Math.hypot(indexTip.x - middleTip.x, indexTip.y - middleTip.y) : 999;
  const dipToDipScrollDist = middleDIP ? Math.hypot(indexDIP.x - middleDIP.x, indexDIP.y - middleDIP.y) : 999;
  const pipToPipScrollDist = middlePIP ? Math.hypot(indexPIP.x - middlePIP.x, indexPIP.y - middlePIP.y) : 999;

  const multiScrollDist = tipToTipScrollDist * 0.60 + dipToDipScrollDist * 0.25 + pipToPipScrollDist * 0.15;
  const indexMiddleRatio = handSize > 0.01 ? multiScrollDist / handSize : 999;

  const thumbTipToMiddleTip = middleTip ? Math.hypot(thumbTip.x - middleTip.x, thumbTip.y - middleTip.y) : 999;
  const thumbIpToMiddleDip = middleDIP ? Math.hypot(thumbIP.x - middleDIP.x, thumbIP.y - middleDIP.y) : 999;

  const multiZoomDist = thumbTipToMiddleTip * 0.70 + thumbIpToMiddleDip * 0.30;
  const thumbMiddleRatio = handSize > 0.01 ? multiZoomDist / handSize : 999;

  const isPinchingIndexThumb = pinchRatio < pinchThreshold;

  // Hysteresis filters
  const scrollThreshold = state.isScrollingActive ? 0.32 : 0.25;
  const isScrolling = indexMiddleRatio < scrollThreshold && !isPinchingIndexThumb;

  const zoomThreshold = state.isZoomingActive ? 0.32 : 0.25;
  const isZooming = thumbMiddleRatio < zoomThreshold && !isPinchingIndexThumb;

  // Zoom pipeline
  if (isZooming) {
    state.isZoomingActive = true;
    state.isScrollingActive = false;
    state.prevScrollY = null;
    state.prevScrollX = null;

    const currentZoomY = (thumbTip.y + thumbIP.y + middleTip.y + middleDIP.y) / 4;
    if (state.prevZoomY !== null) {
      const deltaY = currentZoomY - state.prevZoomY;
      if (Math.abs(deltaY) > 0.001) {
        const zoomFactor = 1.0 - (deltaY * 3.5);
        onZoom?.(zoomFactor);
      }
    }
    state.prevZoomY = currentZoomY;
  }
  // Scroll pipeline
  else if (isScrolling) {
    state.isScrollingActive = true;
    state.isZoomingActive = false;
    state.prevZoomY = null;

    const currentScrollY = (indexTip.y + indexDIP.y + middleTip.y + middleDIP.y) / 4;
    const currentScrollX = (indexTip.x + indexDIP.x + middleTip.x + middleDIP.x) / 4;

    if (state.prevScrollY !== null && state.prevScrollX !== null) {
      const deltaY = (currentScrollY - state.prevScrollY) * 1600;
      const deltaX = (state.prevScrollX - currentScrollX) * 1600;
      onScroll?.(deltaY, deltaX);
    }
    state.prevScrollY = currentScrollY;
    state.prevScrollX = currentScrollX;
  }
  // Reset transitions
  else {
    state.isScrollingActive = false;
    state.isZoomingActive = false;
    state.prevScrollY = null;
    state.prevScrollX = null;
    state.prevZoomY = null;
  }

  // Handle click loops
  if (isScrolling || isZooming) {
    if (state.gestureState === 'PINCH_CANDIDATE') {
      state.gestureState = 'TRACKING';
    }
  } else {
    if (dwellClick) {
      if (!lastDwellPos) {
        onDwellStateChange(finalCursorPos, currentTime);
        dwellProgressUpdater(0);
      } else {
        const dist = Math.hypot(finalCursorPos.x - lastDwellPos.x, finalCursorPos.y - lastDwellPos.y);
        if (dist < 22) {
          const elapsed = currentTime - dwellStart;
          const maxDwell = dwellDurationMs || 1000;
          const pct = Math.min(100, (elapsed / maxDwell) * 100);
          dwellProgressUpdater(pct);
          if (pct >= 100) {
            onClick(finalCursorPos);
            onDwellStateChange(null, 0);
            dwellProgressUpdater(0);
          }
        } else {
          onDwellStateChange(finalCursorPos, currentTime);
          dwellProgressUpdater(0);
        }
      }
    } else {
      const isPinching = pinchRatio < pinchThreshold;

      if (state.gestureState === 'TRACKING') {
        if (isPinching) {
          onClick(finalCursorPos);
          state.gestureState = 'CLICK_COOLDOWN';
          state.cooldownStartTime = currentTime;
        }
      } else if (state.gestureState === 'PINCH_CANDIDATE') {
        if (isPinching) {
          onClick(finalCursorPos);
          state.gestureState = 'CLICK_COOLDOWN';
          state.cooldownStartTime = currentTime;
        } else {
          state.gestureState = 'TRACKING';
        }
      } else if (state.gestureState === 'CLICK_COOLDOWN') {
        const cooldownMs = currentTime - state.cooldownStartTime;
        // Instant rapid fire 100ms feedback instead of old lockout delay
        if (cooldownMs >= 100) {
          if (!isPinching) {
            state.gestureState = 'TRACKING';
          }
        }
      }
    }
  }
}
