import React, { createContext, useContext, ReactNode } from 'react';
import {
  HandState,
  ControlMode,
  BrainMessage,
  BridgeStatus,
  OSPermissionStatus
} from '../types';

export type BridgeProcessStatus = 'unknown' | 'stopped' | 'starting' | 'running' | 'error';

interface AirtouchContextType {
  // Tracking State
  status: HandState;
  controlMode: ControlMode;
  setControlMode: (mode: ControlMode) => void;
  isTracking: boolean;
  errorMessage: string;

  // Settings
  excludeFace: boolean;
  setExcludeFace: (val: boolean) => void;
  dwellClick: boolean;
  setDwellClick: (val: boolean) => void;
  dwellDurationMs: number;
  setDwellDurationMs: (val: number) => void;
  smoothingFactor: number;
  setSmoothingFactor: (val: number) => void;
  pinchThreshold: number;
  setPinchThreshold: (val: number) => void;
  sensitivity: number;
  setSensitivity: (val: number) => void;
  magnetAssist: boolean;
  setMagnetAssist: (val: boolean) => void;
  enableAcceleration: boolean;
  setEnableAcceleration: (val: boolean) => void;
  enableJitterShield: boolean;
  setEnableJitterShield: (val: boolean) => void;
  dominantHand: 'Left' | 'Right';
  setDominantHand: (val: 'Left' | 'Right') => void;

  // Logs & Brain
  logs: string[];
  addLog: (msg: string) => void;
  brainMessages: BrainMessage[];
  brainLoading: boolean;
  brainPrompt: string;
  setBrainPrompt: (val: string) => void;
  queryBrain: (text?: string) => Promise<void>;

  // Bridge
  bridgeActive: boolean;
  setBridgeActive: (val: boolean) => void;
  bridgeStatus: BridgeStatus;
  socketOpen: boolean;
  osPermissionStatus: OSPermissionStatus;
  osPermissionOS: string;
  osPermissionDetail: string;
  triggerVerifyPermissions: () => void;
  downloadPythonBridge: () => void;
  bridgeProcessStatus: BridgeProcessStatus;
  bridgeProcessLog: string[];
  pythonInfo: { available: boolean; version?: string; command?: string };
  checkPython: () => Promise<any>;
  refreshBridgeStatus: () => Promise<any>;
  launchBridge: () => Promise<boolean>;
  stopBridge: () => Promise<boolean>;

  // Control actions
  startTracking: () => void;
  stopTracking: () => void;
  recalibrateWorkspace: () => void;

  // UI State
  zoomFactor: number;
  setZoomFactor: (val: number) => void;
  bgColor: string;
  setBgColor: (val: string) => void;
  showTooltip: boolean;
  setShowTooltip: (val: boolean) => void;

  // Brain Model
  brainModel: string;
  setBrainModel: (val: any) => void;

  // Refs & Refs-proxies (passed through)
  videoRef: React.RefObject<HTMLVideoElement>;
  canvasRef: React.RefObject<HTMLCanvasElement>;
}

const AirtouchContext = createContext<AirtouchContextType | undefined>(undefined);

export function AirtouchProvider({ children, value }: { children: ReactNode, value: AirtouchContextType }) {
  return (
    <AirtouchContext.Provider value={value}>
      {children}
    </AirtouchContext.Provider>
  );
}

export function useAirtouch() {
  const context = useContext(AirtouchContext);
  if (context === undefined) {
    throw new Error('useAirtouch must be used within an AirtouchProvider');
  }
  return context;
}
