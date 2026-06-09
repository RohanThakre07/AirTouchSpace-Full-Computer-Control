
export type Position = { x: number; y: number };
export type HandState = 'STOPPED' | 'INITIALIZING' | 'TRACKING_AI' | 'ERROR';
export type ControlMode = 'app' | 'desktop';

export type GestureStatus = 'TRACKING' | 'PINCH_CANDIDATE' | 'CLICK_COOLDOWN' | 'SCROLLING' | 'ZOOMING';

export interface GestureState {
  gestureState: GestureStatus;
  pinchStartTime: number;
  cooldownStartTime: number;
  initialPinchPos: Position | null;
  isCurrentlyPinching: boolean;
  isScrollingActive: boolean;
  isZoomingActive: boolean;
  lastScrollY: number;
  lastZoomDist: number;
}

export type BrainSender = 'user' | 'brain';

export interface BrainMessage {
  sender: BrainSender;
  text: string;
  model?: string;
}

export type BridgeStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED';
export type OSPermissionStatus = 'PENDING' | 'GRANTED' | 'DENIED' | 'UNKNOWN';

export interface UseHandTrackingProps {
  onCursorMove: (pos: Position, normPos?: Position, gestureInfo?: { isPinching: boolean; isScrolling: boolean; isZooming: boolean }) => void;
  onClick: (pos: Position) => void;
  onScroll?: (deltaY: number, deltaX: number) => void;
  onZoom?: (zoomFactor: number) => void;
  smoothingFactor?: number;
  pinchThreshold?: number;
}

export interface AirtouchSettings {
  excludeFace: boolean;
  dwellClick: boolean;
  dwellDurationMs: number;
  smoothingFactor: number;
  pinchThreshold: number;
  sensitivity: number;
  magnetAssist: boolean;
  enableAcceleration: boolean;
  enableJitterShield: boolean;
}
