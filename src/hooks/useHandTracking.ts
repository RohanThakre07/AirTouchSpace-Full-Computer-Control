import { useEffect, useRef, useState, useCallback } from 'react';

// Centralized Types
import { 
  Position, 
  HandState, 
  ControlMode,
  UseHandTrackingProps 
} from '../types';

// Tracking Modules
import { createInitialGestureState, processAIGestures } from './hand-tracking/gestures';
import { drawAIPipeline } from './hand-tracking/renderer';
import {
  calculateFlexions,
  processAdaptiveWorkspace,
  getMappedCoordinates,
  applyPointerAcceleration,
  applyJitterShield,
  applyMagneticSnapping
} from './hand-tracking/coordinateMapper';

import { OneEuroFilter3D } from './hand-tracking/oneEuroFilter';

// Modular Sub-Hooks
import { useCamera } from './hand-tracking/useCamera';
import { useMediaPipe } from './hand-tracking/useMediaPipe';
import { useClickablesCache } from './hand-tracking/useClickablesCache';
import { useVelocityTracking } from './hand-tracking/useVelocityTracking';
import { useTrackingSettings } from './hand-tracking/useTrackingSettings';

export function useHandTracking({
  onCursorMove,
  onClick,
  onScroll,
  onZoom,
  smoothingFactor: initialSmoothingFactor = 0.65,
  pinchThreshold: initialPinchThreshold = 0.35,
}: UseHandTrackingProps) {
  const [status, setStatus] = useState<HandState>('STOPPED');
  const [errorMessage, setErrorMessage] = useState('');
  const [controlMode, setControlMode] = useState<ControlMode>('app');
  const controlModeRef = useRef(controlMode);

  // Sync controlModeRef
  useEffect(() => {
    controlModeRef.current = controlMode;
  }, [controlMode]);

  // Sub-Hooks
  const { videoRef, initCamera, stopCamera } = useCamera();
  const { landmarkerRef, faceLandmarkerRef, poseLandmarkerRef, initModel, closeModel } = useMediaPipe();
  const { getCachedClickables } = useClickablesCache();
  const { updateVelocity, resetVelocity, velocityRef, directionRef } = useVelocityTracking();
  const { settings, settingsRef } = useTrackingSettings(initialSmoothingFactor, initialPinchThreshold);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isRunningRef = useRef(false);
  const startedRef = useRef(false);
  const requestRef = useRef<number>(0);
  const lastVideoTimeRef = useRef(-1);

  // Frame budget scheduling refs for high-accuracy dual-rate pose/face estimation
  const frameCounterRef = useRef(0);
  const lastFaceResRef = useRef<any[][] | undefined>(undefined);
  const lastPoseResRef = useRef<any[][] | undefined>(undefined);

  // Filter & Gesture State
  const gestureStateRef = useRef(createInitialGestureState());
  const smoothCursorRef = useRef<Position | null>(null);

  // 21 High-precision filters for each hand landmark point
  const handFiltersRef = useRef<OneEuroFilter3D[]>([]);
  const secHandFiltersRef = useRef<OneEuroFilter3D[]>([]);
  if (handFiltersRef.current.length === 0) {
    for (let i = 0; i < 21; i++) {
      handFiltersRef.current.push(new OneEuroFilter3D(0.8, 0.05));
      secHandFiltersRef.current.push(new OneEuroFilter3D(0.8, 0.05));
    }
  }
  
  const pinchStartPosRef = useRef<Position | null>(null);
  
  // Workspace adaptive parameters
  const workspaceRef = useRef({
    centerX: 0.50, centerY: 0.45, halfRangeX: 0.22, halfRangeY: 0.22
  });
  const recalibratePendingRef = useRef(false);
  const lastDwellStateRef = useRef({ pos: null as Position | null, start: 0 });

  // Tracks consecutive frames with a hand detected (for self-heal logic)
  const trackingFramesRef = useRef(0);

  // Handedness voting to prevent flickering when MediaPipe is uncertain
  const handednessVotesRef = useRef({ Right: 0, Left: 0 });
  const lockedHandednessRef = useRef<'Right' | 'Left' | null>(null);

  // DOM update helper for the dwell progress ring (defined BEFORE processAIFrame to avoid TDZ)
  const updateDwellRing = (p: number) => {
    const circle = document.getElementById('virtual-cursor-progress') as any;
    if (!circle) return;
    const circumference = 100.53;
    circle.style.strokeDashoffset = String(circumference - (p / 100) * circumference);
    const parent = circle.parentElement as HTMLElement | null;
    if (parent) parent.style.display = p > 0 ? 'block' : 'none';
  };

  const processAIFrame = (
    landmarks: any[][], 
    faceLandmarks?: any[][], 
    handednesses?: any[][],
    poseLandmarks?: any[][],
    leftHandLandmarksDummy?: any[][],
    isFaceFresh: boolean = true,
    isPoseFresh: boolean = true
  ) => {
    // Hand processing
    const hasHand = landmarks && landmarks.length > 0;
    
    if (!hasHand) {
      if (gestureStateRef.current.gestureState === 'PINCH_CANDIDATE') gestureStateRef.current.gestureState = 'TRACKING';
      smoothCursorRef.current = null;
      trackingFramesRef.current = 0;
      handednessVotesRef.current = { Right: 0, Left: 0 };
      lockedHandednessRef.current = null;
    }

    // Resolve which hand is active/dominant and which is secondary/passive based on setting
    const activeHandType = settingsRef.current.dominantHand || 'Right';
    const passiveHandType = activeHandType === 'Right' ? 'Left' : 'Right';

    let rawActiveHand = null;
    let rawPassiveHand = null;
    let activeHandMediaPipeCat: 'Right' | 'Left' | null = null;

    if (landmarks && landmarks.length > 0) {
      if (landmarks.length === 1) {
        // Single hand: always use it as the active hand regardless of
        // MediaPipe's handedness classification, which is often wrong.
        rawActiveHand = landmarks[0];
        rawPassiveHand = null;
        activeHandMediaPipeCat = handednesses?.[0]?.[0]?.categoryName || null;
      } else {
        // Two hands: use MediaPipe's handednesses output (it's more
        // reliable when both hands are visible for comparison).
        landmarks.forEach((lMark, hIdx) => {
          const cat = handednesses?.[hIdx]?.[0]?.categoryName || (hIdx === 0 ? 'Right' : 'Left');
          if (cat === activeHandType) {
            rawActiveHand = lMark;
            activeHandMediaPipeCat = cat;
          } else if (cat === passiveHandType) {
            rawPassiveHand = lMark;
          }
        });
        // Fallback: if handednesses didn't match, sort spatially.
        // Lower x in raw camera frame = user's right hand.
        if (!rawActiveHand) {
          const sorted = [...landmarks].sort((a, b) => (a[0]?.x ?? 0.5) - (b[0]?.x ?? 0.5));
          rawActiveHand = activeHandType === 'Right' ? sorted[0] : sorted[1];
          rawPassiveHand = activeHandType === 'Right' ? sorted[1] : sorted[0];
          activeHandMediaPipeCat = null;
        }
      }
    }

    const currentTime = Date.now();
    const sf = settingsRef.current.smoothingFactor;
    const minCutoff = Math.max(0.35, 12.0 * Math.pow(1.0 - sf, 1.8));
    const beta = Math.max(0.02, 3.5 * (1.0 - sf));

    let smoothedHand = null;
    let smoothedSecondaryHand = null;

    if (rawActiveHand && rawActiveHand.length > 0) {
        handFiltersRef.current.forEach(f => f.updateParams(minCutoff, beta));
        smoothedHand = rawActiveHand.map((pt: any, i: number) => {
          if (i < handFiltersRef.current.length) {
            const res = handFiltersRef.current[i].filter(pt.x, pt.y, pt.z || 0, currentTime);
            return { ...pt, x: res.x, y: res.y, z: res.z };
          }
          return pt;
        });
    }

    if (rawPassiveHand && rawPassiveHand.length > 0) {
        secHandFiltersRef.current.forEach(f => f.updateParams(minCutoff, beta));
        smoothedSecondaryHand = rawPassiveHand.map((pt: any, i: number) => {
          if (i < secHandFiltersRef.current.length) {
            const res = secHandFiltersRef.current[i].filter(pt.x, pt.y, pt.z || 0, currentTime);
            return { ...pt, x: res.x, y: res.y, z: res.z };
          }
          return pt;
        });
    }

    const hand = smoothedHand || rawActiveHand;
    let isPinching = false;
    let finalPos = { x: 0, y: 0 };
    let ws = workspaceRef.current;
    let palmLength = 0;
    let handSize = 0.01;
    let rawHandedness = activeHandType;

    if (hand && hand.length > 0) {
        const wrist = hand[0];

        // Face guard
        const wristXNorm = 1.0 - wrist.x;
        const isInFaceZone = settingsRef.current.excludeFace && (wristXNorm > 0.22 && wristXNorm < 0.78 && wrist.y < 0.55);

        if (!isInFaceZone) {
            const sWrist = hand[0];
            const sThumb = hand[4];
            const sIndex = hand[8];
            const sMiddle = hand[12];
            const sMcp = hand[9];
            const sPinkyMCP = hand[17];
            const sIndexMCP = hand[5];

            const { shakeStabilizerActive } = updateVelocity(sWrist, currentTime);

            palmLength = Math.hypot(sWrist.x - sMcp.x, sWrist.y - sMcp.y);
            const mcpWidth = sPinkyMCP ? Math.hypot(sIndexMCP.x - sPinkyMCP.x, sIndexMCP.y - sPinkyMCP.y) : palmLength * 0.8;
            handSize = Math.max(0.01, (palmLength + mcpWidth) / 2);

            const pThr = settingsRef.current.pinchThreshold * (gestureStateRef.current.isCurrentlyPinching ? 1.2 : 1.0);
            isPinching = Math.hypot(sIndex.x - sThumb.x, sIndex.y - sThumb.y) / handSize < pThr;
            
            // Voting/locking mechanism using MediaPipe's actual classification
            if (activeHandMediaPipeCat) {
              if (activeHandMediaPipeCat === 'Right') {
                handednessVotesRef.current.Right++;
                handednessVotesRef.current.Left = 0;
              } else {
                handednessVotesRef.current.Left++;
                handednessVotesRef.current.Right = 0;
              }
              if (handednessVotesRef.current.Right >= 5) lockedHandednessRef.current = 'Right';
              if (handednessVotesRef.current.Left >= 5) lockedHandednessRef.current = 'Left';
            }
            rawHandedness = lockedHandednessRef.current || activeHandMediaPipeCat || activeHandType;

            // 3D hand orientation
            const lx0 = 1.0 - sWrist.x;
            const lx5 = 1.0 - sIndexMCP.x;
            const lx17 = 1.0 - sPinkyMCP.x;
            const det2d = (lx5 - lx0) * (sPinkyMCP.y - sWrist.y) - (sIndexMCP.y - sWrist.y) * (lx17 - lx0);
            
            const isRightHand = rawHandedness === 'Right';
            const isPalmFacingCamera = isRightHand ? det2d > 0 : det2d < 0;

            if (!isPalmFacingCamera) {
              isPinching = false;
            }
            
            gestureStateRef.current.isCurrentlyPinching = isPinching;
            
            const xNorm = 1.0 - sIndex.x;
            const yNorm = sIndex.y;

            ws = processAdaptiveWorkspace(
                xNorm, yNorm, 
                workspaceRef.current.centerX, workspaceRef.current.centerY, 
                workspaceRef.current.halfRangeX, workspaceRef.current.halfRangeY, 
                recalibratePendingRef.current, () => {}
            );
            workspaceRef.current = ws;
            if (ws.calibrated) recalibratePendingRef.current = false;

            const coords = getMappedCoordinates(
                xNorm, yNorm, 
                ws.centerX - ws.halfRangeX, ws.centerX + ws.halfRangeX, 
                ws.centerY - ws.halfRangeY, ws.centerY + ws.halfRangeY, 
                settingsRef.current.sensitivity
            );

            let fx = coords.xMapped * window.innerWidth;
            let fy = coords.yMapped * window.innerHeight;

            if (!smoothCursorRef.current) smoothCursorRef.current = { x: fx, y: fy };
            const dt = (currentTime - lastVideoTimeRef.current) / 1000;
            const acc = applyPointerAcceleration(fx, fy, smoothCursorRef.current.x, smoothCursorRef.current.y, dt, settingsRef.current.enableAcceleration);
            fx = acc.x; fy = acc.y;

            if (isPinching) {
                if (!pinchStartPosRef.current) pinchStartPosRef.current = { x: fx, y: fy };
                else if (Math.hypot(fx - pinchStartPosRef.current.x, fy - pinchStartPosRef.current.y) < 20) { 
                    fx = pinchStartPosRef.current.x; 
                    fy = pinchStartPosRef.current.y; 
                }
            } else pinchStartPosRef.current = null;

            if (!isPinching) {
                const s = applyJitterShield(fx, fy, smoothCursorRef.current.x, smoothCursorRef.current.y, dt, settingsRef.current.enableJitterShield);
                fx = s.x; fy = s.y;
            }

            smoothCursorRef.current = { x: fx, y: fy };

            let finalX = fx, finalY = fy;
            if (settingsRef.current.magnetAssist) {
                const snapped = applyMagneticSnapping(fx, fy, getCachedClickables(), true, isPinching || gestureStateRef.current.gestureState === 'CLICK_COOLDOWN');
                finalX = snapped.x; finalY = snapped.y;
            }

            finalPos = { x: finalX, y: finalY };
            onCursorMove(finalPos, { x: finalX / window.innerWidth, y: finalY / window.innerHeight }, {
                isPinching,
                isScrolling: gestureStateRef.current.isScrollingActive,
                isZooming: gestureStateRef.current.isZoomingActive
            });

            processAIGestures(gestureStateRef.current, {
                hand, handSize, palmLength,
                pinchThreshold: settingsRef.current.pinchThreshold,
                dwellClick: settingsRef.current.dwellClick,
                currentTime, onClick, onScroll, onZoom,
                finalCursorPos: finalPos,
                dwellProgressUpdater: (p) => updateDwellRing(p),
                lastDwellPos: lastDwellStateRef.current.pos,
                dwellStart: lastDwellStateRef.current.start,
                onDwellStateChange: (pos, start) => { lastDwellStateRef.current = { pos, start }; },
                addLog: () => {},
                dwellDurationMs: settingsRef.current.dwellDurationMs
            });
        }
    }

    // Render
    if (canvasRef.current && videoRef.current) {
      const renderHand = hand || [];
      const renderSecondaryHand = smoothedSecondaryHand || rawPassiveHand || [];
      drawAIPipeline({
        canvas: canvasRef.current, video: videoRef.current, hand: renderHand,
        faceLandmarks: faceLandmarks && faceLandmarks.length > 0 ? faceLandmarks[0] : undefined,
        poseLandmarks: poseLandmarks && poseLandmarks.length > 0 ? poseLandmarks[0] : undefined,
        leftHandLandmarks: renderSecondaryHand,
        excludeFace: settingsRef.current.excludeFace, isCurrentlyPinching: isPinching,
        isScrollingActive: gestureStateRef.current.isScrollingActive,
        isZoomingActive: gestureStateRef.current.isZoomingActive,
        pinchThreshold: settingsRef.current.pinchThreshold,
        pinchRatio: renderHand.length > 0 ? Math.hypot(renderHand[8].x - renderHand[4].x, renderHand[8].y - renderHand[4].y) / handSize : 0,
        ...calculateFlexions(renderHand, palmLength),
        wristVelocity: velocityRef.current, wristDirection: directionRef.current, shakeStabilizerActive: false,
        minXNorm: ws.centerX - ws.halfRangeX, maxXNorm: ws.centerX + ws.halfRangeX,
        minYNorm: ws.centerY - ws.halfRangeY, maxYNorm: ws.centerY + ws.halfRangeY,
        handedness: rawHandedness as any,
        isFaceFresh,
        isPoseFresh
      });
    }
  };

  const loop = () => {
    if (!isRunningRef.current || !videoRef.current) return;
    try {
      const v = videoRef.current;
      if (v.readyState >= 2 && v.videoWidth > 0) {
        if (canvasRef.current) { canvasRef.current.width = v.videoWidth; canvasRef.current.height = v.videoHeight; }
        if (landmarkerRef.current) {
          const n = performance.now();
          if (n > lastVideoTimeRef.current) {
            lastVideoTimeRef.current = n;
            
            frameCounterRef.current++;
            const frameIdx = frameCounterRef.current;
            
            const handRes = landmarkerRef.current.detectForVideo(v, n);
            let isFaceFresh = false;
            let isPoseFresh = false;
            
            if (frameIdx % 2 === 0) {
              const faceRes = faceLandmarkerRef.current?.detectForVideo(v, n);
              if (faceRes && faceRes.faceLandmarks && faceRes.faceLandmarks.length > 0) {
                lastFaceResRef.current = faceRes.faceLandmarks;
                isFaceFresh = true;
              }
            } else {
              const poseRes = poseLandmarkerRef.current?.detectForVideo(v, n);
              if (poseRes && poseRes.landmarks && poseRes.landmarks.length > 0) {
                lastPoseResRef.current = poseRes.landmarks;
                isPoseFresh = true;
              }
            }

            const landmarks = handRes?.landmarks || [];
            const secondaryHand = landmarks.length > 1 ? landmarks[1] : [];
            
            processAIFrame(
              landmarks, 
              lastFaceResRef.current || [], 
              handRes?.handednesses || [],
              lastPoseResRef.current || [],
              secondaryHand as any,
              isFaceFresh,
              isPoseFresh
            );
          }
        } else if (canvasRef.current) {
          const ctx = canvasRef.current.getContext('2d');
          if (ctx) {
            const cw = canvasRef.current.width;
            const ch = canvasRef.current.height;
            if (cw > 0 && ch > 0) {
              ctx.save();
              ctx.clearRect(0, 0, cw, ch);
              ctx.translate(cw, 0);
              ctx.scale(-1, 1);
              ctx.drawImage(v, 0, 0, cw, ch);
              ctx.restore();
            }
          }
        }
      }
    } catch (e) {
      console.warn('[useHandTracking] frame error:', e);
    }
    if (isRunningRef.current) requestRef.current = requestAnimationFrame(loop);
  };

  const start = async () => {
    if (startedRef.current) return;
    startedRef.current = true;
    setStatus('INITIALIZING');
    const ok = await initCamera(setStatus, setErrorMessage);
    if (!ok) {
      startedRef.current = false;
      return;
    }
    if (!landmarkerRef.current) {
      await initModel(() => {});
    }
    const isUsingAI = !!landmarkerRef.current;
    setStatus(isUsingAI ? 'TRACKING_AI' : 'ERROR');
    if (!isUsingAI) {
      setErrorMessage('MediaPipe failed to initialize. AI Landmarks unavailable.');
      startedRef.current = false;
      return;
    }
    isRunningRef.current = true;
    lastVideoTimeRef.current = -1;
    frameCounterRef.current = 0;
    handFiltersRef.current.forEach(f => f.reset());
    secHandFiltersRef.current.forEach(f => f.reset());
    requestRef.current = requestAnimationFrame(loop);
  };

  const stop = useCallback(() => {
    isRunningRef.current = false;
    cancelAnimationFrame(requestRef.current);
    stopCamera();
    setStatus('STOPPED');
    updateDwellRing(0);
    resetVelocity();
    startedRef.current = false;
  }, [stopCamera, resetVelocity]);

  // Free MediaPipe models on component unmount only
  useEffect(() => {
    return () => {
      closeModel();
    };
  }, [closeModel]);

  return {
    ...settings,
    videoRef, canvasRef, status, errorMessage, start, stop,
    controlMode, setControlMode,
    recalibrateWorkspace: () => { recalibratePendingRef.current = true; },
  };
}
