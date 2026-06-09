
import { useState, useRef, useEffect } from 'react';

export function useTrackingSettings(initialSmoothing: number, initialPinch: number) {
  const [excludeFace, setExcludeFace] = useState(false);
  const [smoothingFactor, setSmoothingFactor] = useState(initialSmoothing);
  const [pinchThreshold, setPinchThreshold] = useState(initialPinch);
  const [dwellClick, setDwellClick] = useState(false);
  const [magnetAssist, setMagnetAssist] = useState(true);
  const [sensitivity, setSensitivity] = useState(1.2);
  const [enableAcceleration, setEnableAcceleration] = useState(true);
  const [enableJitterShield, setEnableJitterShield] = useState(true);
  const [dwellDurationMs, setDwellDurationMs] = useState(1000);
  const [dominantHand, setDominantHand] = useState<'Right' | 'Left'>('Right');

  // Refs for tracking loop to avoid closures
  const settingsRef = useRef({
    excludeFace,
    smoothingFactor,
    pinchThreshold,
    dwellClick,
    magnetAssist,
    sensitivity,
    enableAcceleration,
    enableJitterShield,
    dwellDurationMs,
    dominantHand
  });

  useEffect(() => {
    settingsRef.current = {
      excludeFace,
      smoothingFactor,
      pinchThreshold,
      dwellClick,
      magnetAssist,
      sensitivity,
      enableAcceleration,
      enableJitterShield,
      dwellDurationMs,
      dominantHand
    };
  }, [
    excludeFace, smoothingFactor, 
    pinchThreshold, dwellClick, magnetAssist, sensitivity, 
    enableAcceleration, enableJitterShield, dwellDurationMs,
    dominantHand
  ]);

  return {
    settings: {
      excludeFace, setExcludeFace,
      smoothingFactor, setSmoothingFactor,
      pinchThreshold, setPinchThreshold,
      dwellClick, setDwellClick,
      magnetAssist, setMagnetAssist,
      sensitivity, setSensitivity,
      enableAcceleration, setEnableAcceleration,
      enableJitterShield, setEnableJitterShield,
      dwellDurationMs, setDwellDurationMs,
      dominantHand, setDominantHand
    },
    settingsRef
  };
}
