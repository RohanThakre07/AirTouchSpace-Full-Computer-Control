import { Position } from '../../types';
import { drawFacePipeline } from './faceRenderer';
import { analyzeWrist, drawWristTelemetryHUD } from './wristTelemetry';
import { analyzeElbow, drawElbowTelemetryHUD } from './elbowTelemetry';
import { reconstructFullBodySkeleton } from './skeletonReconstruction';
import { drawSkeletonHUD } from './skeletonHUD';

export interface DrawAIPipelineProps {
  canvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  hand: any[];
  faceLandmarks?: any[];
  poseLandmarks?: any[];
  leftHandLandmarks?: any[];
  excludeFace: boolean;
  isCurrentlyPinching: boolean;
  isScrollingActive: boolean;
  isZoomingActive: boolean;
  pinchThreshold: number;
  pinchRatio: number;
  thumbFlex: number;
  indexFlex: number;
  middleFlex: number;
  ringFlex: number;
  pinkyFlex: number;
  wristVelocity: number;
  wristDirection: Position;
  shakeStabilizerActive: boolean;
  minXNorm?: number;
  maxXNorm?: number;
  minYNorm?: number;
  maxYNorm?: number;
  handedness?: 'Left' | 'Right';
  isFaceFresh?: boolean;
  isPoseFresh?: boolean;
}

export function drawAIPipeline(props: DrawAIPipelineProps) {
  const {
    canvas,
    video,
    hand,
    faceLandmarks,
    poseLandmarks,
    leftHandLandmarks,
    excludeFace,
    isCurrentlyPinching,
    isScrollingActive,
    isZoomingActive,
    pinchThreshold,
    pinchRatio,
    thumbFlex,
    indexFlex,
    middleFlex,
    ringFlex,
    pinkyFlex,
    wristVelocity,
    wristDirection,
    shakeStabilizerActive,
    minXNorm,
    maxXNorm,
    minYNorm,
    maxYNorm,
    handedness = 'Right',
    isFaceFresh = true,
    isPoseFresh = true
  } = props;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const time = Date.now();
  
  // 3D ORIENTATION RESOLUTION SYSTEM (YAW, PITCH, ROLL & HANDEDNESS DETECTOR)
  const isRightHand = handedness === 'Right';
  
  let isPalmFront = true;

  // -- ORIENTATION CALCULATION START --
  const pt0 = hand && hand[0];
  const pt5 = hand && hand[5];
  const pt17 = hand && hand[17];
  if (pt0 && pt5 && pt17) {
    const s0 = { x: (1.0 - pt0.x) * w, y: pt0.y * h, z: pt0.z || 0 };
    const s5 = { x: (1.0 - pt5.x) * w, y: pt5.y * h, z: pt5.z || 0 };
    const s17 = { x: (1.0 - pt17.x) * w, y: pt17.y * h, z: pt17.z || 0 };
    const ux = s5.x - s0.x;
    const uy = s5.y - s0.y;
    const vx = s17.x - s0.x;
    const vy = s17.y - s0.y;
    const det2d = ux * vy - uy * vx;
    isPalmFront = isRightHand ? det2d > 0 : det2d < 0;
  }
  // -- ORIENTATION CALCULATION END --

  // -- RECONSTRUCTION ENGINE START --
  // Use performance.now() for more accurate delta time
  const lastTime = (window as any)._lastPipelineTime || performance.now();
  const now = performance.now();
  const dt = Math.max(0.001, (now - lastTime) / 1000);
  (window as any)._lastPipelineTime = now;

  // Retrieve last skeleton to anchor elbow detection
  const lastSkeleton = (window as any)._lastSkeleton;

  // Faster anchor resolution
  const getAnchorJoint = (side: 'l' | 'r', jointType: 'shoulder' | 'elbow' | 'wrist') => {
    const idx = side === 'l' 
      ? (jointType === 'shoulder' ? 11 : jointType === 'elbow' ? 13 : 15)
      : (jointType === 'shoulder' ? 12 : jointType === 'elbow' ? 14 : 16);
    
    if (poseLandmarks && poseLandmarks[idx]) {
      const raw = poseLandmarks[idx];
      const vis = raw.visibility ?? 1.0;
      if (vis > 0.45) {
        return {
          x: (1.0 - raw.x) * w,
          y: raw.y * h,
          z: (raw.z ?? 0) * w,
          confidence: vis
        };
      }
    }
    const key = `${jointType}_${side}`;
    if (lastSkeleton && lastSkeleton.joints[key]) {
      const j = lastSkeleton.joints[key];
      if (j.confidence > 0.4) {
        return {
          x: j.x,
          y: j.y,
          z: j.z,
          confidence: j.confidence * 0.8
        };
      }
    }
    return undefined;
  };

  // Map respective hand landmark inputs depending on dominant handedness
  const rightHand = isRightHand ? hand : (leftHandLandmarks || []);
  const leftHand = !isRightHand ? hand : (leftHandLandmarks || []);

  const rightShoulderAnchor = getAnchorJoint('r', 'shoulder');
  const rightElbowAnchor = getAnchorJoint('r', 'elbow');

  const leftShoulderAnchor = getAnchorJoint('l', 'shoulder');
  const leftElbowAnchor = getAnchorJoint('l', 'elbow');

  const rightElbowTelemetry = analyzeElbow(
    rightHand, canvas, video, wristDirection.y, isPalmFront, 
    rightShoulderAnchor, rightElbowAnchor, 
    faceLandmarks, true
  );

  const leftElbowTelemetry = analyzeElbow(
    leftHand, canvas, video, wristDirection.y, isPalmFront, 
    leftShoulderAnchor, leftElbowAnchor, 
    faceLandmarks, false
  );

  const skeleton = reconstructFullBodySkeleton(
    poseLandmarks as any,
    faceLandmarks as any,
    isRightHand ? (hand as any) : (leftHandLandmarks && leftHandLandmarks.length > 0 ? (leftHandLandmarks as any) : undefined),
    isRightHand ? (leftHandLandmarks && leftHandLandmarks.length > 0 ? (leftHandLandmarks as any) : undefined) : (hand as any),
    rightElbowTelemetry,
    leftElbowTelemetry,
    w, h, dt,
    isPoseFresh,
    isFaceFresh
  );

  // Set backward-compatible local variables for the rest of target HUD code
  const elbowTelemetry = isRightHand ? rightElbowTelemetry : leftElbowTelemetry;

  // Persist skeleton for next frame
  (window as any)._lastSkeleton = skeleton;
  // -- RECONSTRUCTION ENGINE END --

  // 3D ORIENTATION RESOLUTION SYSTEM (YAW, PITCH, ROLL & HANDEDNESS DETECTOR)
  let handOrientationLabel = isPalmFront ? 'PALM [FRONT]' : 'BACK [REVERSE]';
  let yaw = 0;
  let pitch = 0;
  let roll = 0;
  let normalRay = { x: 0, y: 0, z: 1 };
  let palmCenter = { x: 0, y: 0 };
  let has3DDetails = false;

  const pt9 = hand && hand[9];

  if (pt0 && pt5 && pt17) {
    has3DDetails = true;
    const s0 = { x: (1.0 - pt0.x) * w, y: pt0.y * h, z: pt0.z || 0 };
    const s5 = { x: (1.0 - pt5.x) * w, y: pt5.y * h, z: pt5.z || 0 };
    const s17 = { x: (1.0 - pt17.x) * w, y: pt17.y * h, z: pt17.z || 0 };

    const ux = s5.x - s0.x;
    const uy = s5.y - s0.y;
    // Scale depth dimension relative to screen size to make vectors proportional
    const uz = (s5.z - s0.z) * w;

    const vx = s17.x - s0.x;
    const vy = s17.y - s0.y;
    const vz = (s17.z - s0.z) * w;

    // 2D Winding Determinant in screen space
    const det2d = ux * vy - uy * vx;
    isPalmFront = isRightHand ? det2d > 0 : det2d < 0;
    handOrientationLabel = isPalmFront ? 'PALM [FRONT]' : 'BACK [REVERSE]';

    // 3D Cross Product representing palm normal
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;

    const normalLen = Math.hypot(nx, ny, nz);
    if (normalLen > 0.001) {
      nx /= normalLen;
      ny /= normalLen;
      nz /= normalLen;
    }

    const directionCorrection = isRightHand ? 1.0 : -1.0;
    normalRay = { x: nx * directionCorrection, y: ny * directionCorrection, z: nz * directionCorrection };

    // Centroid of knuckles & wrist for 3D visual anchor
    if (pt9) {
      const s9 = { x: (1.0 - pt9.x) * w, y: pt9.y * h };
      palmCenter = { x: (s0.x + s5.x + s9.x + s17.x) / 4, y: (s0.y + s5.y + s9.y + s17.y) / 4 };
    } else {
      palmCenter = { x: (s0.x + s5.x + s17.x) / 3, y: (s0.y + s5.y + s17.y) / 3 };
    }

    // Euler Orientation Angles computation (Pitch, Yaw, Roll)
    pitch = Math.round(Math.asin(-normalRay.y) * (180 / Math.PI));
    yaw = Math.round(Math.atan2(normalRay.x, normalRay.z) * (180 / Math.PI));
    
    // Roll lateral angle
    roll = Math.round(Math.atan2(s17.y - s5.y, s17.x - s5.x) * (180 / Math.PI));
    if (!isPalmFront) {
      roll = roll + 180;
    }
    roll = ((roll + 180) % 360) - 180;
  }

  // Clear and mirror feed
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();

  ctx.save();

  // 1. PROCEDURAL CYBERNETIC FACE & BODY MESH
  const handNode = hand && hand[0];
  const handActive = !!handNode;

  drawFacePipeline({
    ctx,
    faceLandmarks: faceLandmarks || [],
    width: w,
    height: h,
    handActive,
    handNode,
    excludeFace
  });

  // 1.5 FULL BODY SKELETAL RECONSTRUCTION HUD
  drawSkeletonHUD(ctx, skeleton, w, h);

  // Neural Bridge (Linking hand to face when in proximity)
  if (handActive && faceLandmarks && faceLandmarks.length > 0) {
    const wristNode = hand[0];
    const noseTip = faceLandmarks[1];
    if (wristNode && noseTip) {
      const wx = (1.0 - wristNode.x) * w;
      const wy = wristNode.y * h;
      const nx = (1.0 - noseTip.x) * w;
      const ny = noseTip.y * h;
      const dist = Math.hypot(wx - nx, wy - ny);

      if (dist < 300) {
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.15)';
        ctx.lineWidth = 1;
        ctx.setLineDash([8, 12]);
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        const pulse = (time % 2000) / 2000;
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(wx + (nx - wx) * pulse, wy + (ny - wy) * pulse, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Adaptive workspace calibrator box

  // Draw adaptive workspace calibrator box
  if (minXNorm !== undefined && maxXNorm !== undefined && minYNorm !== undefined && maxYNorm !== undefined) {
    ctx.save();
    const boxLeft = minXNorm * w;
    const boxRight = maxXNorm * w;
    const boxTop = minYNorm * h;
    const boxBottom = maxYNorm * h;

    ctx.strokeStyle = 'rgba(6, 182, 212, 0.24)';
    ctx.lineWidth = 1.0;
    ctx.setLineDash([3, 5]);
    ctx.strokeRect(boxLeft, boxTop, boxRight - boxLeft, boxBottom - boxTop);

    // Draw little futuristic corners for the tracking pad
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([]);
    const clen = 8; // corner length
    
    // Top-Left corner
    ctx.beginPath();
    ctx.moveTo(boxLeft + clen, boxTop);
    ctx.lineTo(boxLeft, boxTop);
    ctx.lineTo(boxLeft, boxTop + clen);
    ctx.stroke();

    // Top-Right corner
    ctx.beginPath();
    ctx.moveTo(boxRight - clen, boxTop);
    ctx.lineTo(boxRight, boxTop);
    ctx.lineTo(boxRight, boxTop + clen);
    ctx.stroke();

    // Bottom-Left corner
    ctx.beginPath();
    ctx.moveTo(boxLeft + clen, boxBottom);
    ctx.lineTo(boxLeft, boxBottom);
    ctx.lineTo(boxLeft, boxBottom - clen);
    ctx.stroke();

    // Bottom-Right corner
    ctx.beginPath();
    ctx.moveTo(boxRight - clen, boxBottom);
    ctx.lineTo(boxRight, boxBottom);
    ctx.lineTo(boxRight, boxBottom - clen);
    ctx.stroke();

    // Subtle label indicating adaptive airspace coordinates
    ctx.fillStyle = 'rgba(6, 182, 212, 0.65)';
    ctx.font = '7px monospace';
    ctx.fillText('ADAPTIVE_ZONE', boxLeft + 4, boxTop - 4);
    ctx.restore();
  }

  // Render Hands
  const drawSpecificHand = (hLandmarks: any[], isDom: boolean, hSide: 'Left' | 'Right') => {
    const hand = hLandmarks;
    const isRightHand = hSide === 'Right';
    
    // Resolve local hand parameters & orientation
    let isPalmFront = true;
    let handOrientationLabel = 'PALM [FRONT]';
    let normalRay = { x: 0, y: 0, z: 0 };
    let palmCenter = { x: 0, y: 0 };
    let pitch = 0, yaw = 0, roll = 0;
    let has3DDetails = false;

    const pt0 = hand[0];
    const pt5 = hand[5];
    const pt17 = hand[17];
    if (pt0 && pt5 && pt17) {
      has3DDetails = true;
      const s0 = { x: (1.0 - pt0.x) * w, y: pt0.y * h, z: pt0.z || 0 };
      const s5 = { x: (1.0 - pt5.x) * w, y: pt5.y * h, z: pt5.z || 0 };
      const s17 = { x: (1.0 - pt17.x) * w, y: pt17.y * h, z: pt17.z || 0 };

      const ux = s5.x - s0.x;
      const uy = s5.y - s0.y;
      const uz = (s5.z - s0.z) * w;

      const vx = s17.x - s0.x;
      const vy = s17.y - s0.y;
      const vz = (s17.z - s0.z) * w;

      const det2d = ux * vy - uy * vx;
      isPalmFront = isRightHand ? det2d > 0 : det2d < 0;
      handOrientationLabel = isPalmFront ? 'PALM [FRONT]' : 'BACK [REVERSE]';

      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;

      const normalLen = Math.hypot(nx, ny, nz);
      if (normalLen > 0.001) {
        nx /= normalLen;
        ny /= normalLen;
        nz /= normalLen;
      }

      const directionCorrection = isRightHand ? 1.0 : -1.0;
      normalRay = { x: nx * directionCorrection, y: ny * directionCorrection, z: nz * directionCorrection };

      const pt9 = hand[9];
      if (pt9) {
        const s9 = { x: (1.0 - pt9.x) * w, y: pt9.y * h };
        palmCenter = { x: (s0.x + s5.x + s9.x + s17.x) / 4, y: (s0.y + s5.y + s9.y + s17.y) / 4 };
      } else {
        palmCenter = { x: (s0.x + s5.x + s17.x) / 3, y: (s0.y + s5.y + s17.y) / 3 };
      }

      pitch = Math.round(Math.asin(-normalRay.y) * (180 / Math.PI));
      yaw = Math.round(Math.atan2(normalRay.x, normalRay.z) * (180 / Math.PI));
      roll = Math.round(Math.atan2(s17.y - s5.y, s17.x - s5.x) * (180 / Math.PI));
      if (!isPalmFront) {
        roll = roll + 180;
      }
      roll = ((roll + 180) % 360) - 180;
    }

    let pLen = 0.05, handSize = 0.01;
    if (hand[0] && hand[9]) {
      pLen = Math.hypot(hand[0].x - hand[9].x, hand[0].y - hand[9].y);
      const mWidth = hand[17] ? Math.hypot(hand[5].x - hand[17].x, hand[5].y - hand[17].y) : pLen * 0.8;
      handSize = Math.max(0.01, (pLen + mWidth) / 2);
    }

    const getFlexionLocal = (tipIdx: number, mcpIdx: number) => {
      const tipP = hand[tipIdx];
      const mcpP = hand[mcpIdx];
      if (!tipP || !mcpP || pLen <= 0.001) return 0;
      const dist = Math.hypot(tipP.x - mcpP.x, tipP.y - mcpP.y);
      const ratio = dist / pLen;
      return Math.max(0, Math.min(100, Math.round(((1.6 - ratio) / 1.2) * 100)));
    };

    const thumbFlex = getFlexionLocal(4, 2);
    const indexFlex = getFlexionLocal(8, 5);
    const middleFlex = getFlexionLocal(12, 9);
    const ringFlex = getFlexionLocal(16, 13);
    const pinkyFlex = getFlexionLocal(20, 17);

    const isCurrentlyPinching = isDom ? props.isCurrentlyPinching : (hand[8] && hand[4] ? Math.hypot(hand[8].x - hand[4].x, hand[8].y - hand[4].y) / handSize < props.pinchThreshold : false);
    const isScrollingActive = isDom ? props.isScrollingActive : false;
    const isZoomingActive = isDom ? props.isZoomingActive : false;

    const wristVelocity = isDom ? props.wristVelocity : 0;
    const wristDirection = isDom ? props.wristDirection : { x: 0, y: 0 };
    const elbowTelemetry = isRightHand ? rightElbowTelemetry : leftElbowTelemetry;

    const handActive = hand && hand.length > 0;
    const wristNode = hand[0];

    // 2. ADAPTIVE PERIMETER ENVELOPE SHADING (Holographic spatial volume)
    ctx.save();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.025)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    // We trace a sweeping perimeter from Wrist, through thumb, index, mid, ring, pinky, and back
    const perimeterIdxs = [0, 1, 2, 3, 4, 8, 12, 16, 20, 19, 18, 17, 0];
    perimeterIdxs.forEach((idx, i) => {
      const pt = hand[idx];
      if (pt) {
        const px = (1.0 - pt.x) * w;
        const py = pt.y * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

  // 2.5 HOLOGRAPHIC 3D NORMAL PERSPECTIVE RAY POINTER
  if (has3DDetails && handActive) {
    ctx.save();
    
    const palmLengthPx = Math.hypot((1.0 - pt5.x) * w - (1.0 - pt0.x) * w, pt5.y * h - pt0.y * h);
    const laserLength = palmLengthPx * 1.5;
    
    // Target endpoint along normal vector
    const ex = palmCenter.x + normalRay.x * laserLength;
    const ey = palmCenter.y + normalRay.y * laserLength;

    const normalColor = isPalmFront ? 'rgba(34, 211, 238, 0.8)' : 'rgba(249, 115, 22, 0.8)';

    // Draw coordinate connection line
    ctx.strokeStyle = normalColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(palmCenter.x, palmCenter.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Concentric perspective rings along the ray to create real depth projection
    const ringSamples = 4;
    for (let step = 1; step <= ringSamples; step++) {
      const t = step / ringSamples;
      const rx = palmCenter.x + (ex - palmCenter.x) * t;
      const ry = palmCenter.y + (ey - palmCenter.y) * t;
      
      const depthScale = 0.5 + t * 0.5;
      const radius = palmLengthPx * 0.23 * depthScale;

      ctx.strokeStyle = isPalmFront ? `rgba(6, 182, 212, ${0.1 + t * 0.4})` : `rgba(249, 115, 22, ${0.1 + t * 0.4})`;
      ctx.fillStyle = isPalmFront ? `rgba(6, 182, 212, ${0.02 * t})` : `rgba(249, 115, 22, ${0.02 * t})`;
      ctx.lineWidth = 1.0;
      
      ctx.save();
      ctx.translate(rx, ry);
      const angle = Math.atan2(normalRay.y, normalRay.x);
      ctx.rotate(angle);
      
      const lateralFactor = Math.max(0.18, Math.abs(normalRay.z));
      
      ctx.beginPath();
      // Ensure safe fallback if ellipse() is not supported (though standard in Canvas 2D)
      if (ctx.ellipse) {
        ctx.ellipse(0, 0, radius, radius * lateralFactor, 0, 0, Math.PI * 2);
      } else {
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Glowing target tip reticle at endpoint
    ctx.fillStyle = normalColor;
    ctx.beginPath();
    ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = normalColor;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  // 3. COMPLETE PRIMARY SKELETAL BONES WITH FLOATING NEURAL SIGNAL PACKETS
  const PRIMARY_BONES = [
    [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
    [0, 5], [5, 6], [6, 7], [7, 8], // Index
    [0, 9], [9, 10], [10, 11], [11, 12], // Middle
    [0, 13], [13, 14], [14, 15], [15, 16], // Ring
    [0, 17], [17, 18], [18, 19], [19, 20], // Pinky
    [5, 9], [9, 13], [13, 17], // Palm knuckles ridge
    [0, 5], [0, 17] // Palm boundary
  ];

  ctx.save();
  PRIMARY_BONES.forEach(([startIdx, endIdx]) => {
    const startPart = hand[startIdx];
    const endPart = hand[endIdx];
    if (startPart && endPart) {
      const sx = (1.0 - startPart.x) * w;
      const sy = startPart.y * h;
      const ex = (1.0 - endPart.x) * w;
      const ey = endPart.y * h;

      // Draw wider soft background glow
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Draw razor-sharp core bone line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Density pulses along bones based on sinusoidal waves
      const pulse = (Math.sin(time / 140) + 1) / 2;
      for (let step = 1; step <= 3; step++) {
        const t = step / 4;
        const intX = sx + (ex - sx) * t;
        const intY = sy + (ey - sy) * t;

        ctx.fillStyle = `rgba(34, 211, 238, ${0.45 + pulse * 0.45})`;
        ctx.beginPath();
        ctx.arc(intX, intY, 2.0, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  });
  ctx.restore();

  // 4. DEEP INTER-FINGER SYNAPTIC WEBS (High-density complex connections)
  // Connects adjacent fingers laterally to form a highly integrated sensor grid
  const LATERAL_WEBS = [
    [4, 8], [8, 12], [12, 16], [16, 20],   // Distal fingertip web
    [3, 7], [7, 11], [11, 15], [15, 19],   // DIP joint web
    [2, 6], [6, 10], [10, 14], [14, 18],   // PIP joint web
    [1, 5], [5, 9], [9, 13], [13, 17],     // MCP knuckle web
  ];

  ctx.save();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.08)';
  ctx.lineWidth = 0.75;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  LATERAL_WEBS.forEach(([sIdx, eIdx]) => {
    const sPart = hand[sIdx];
    const ePart = hand[eIdx];
    if (sPart && ePart) {
      const sx = (1.0 - sPart.x) * w;
      const sy = sPart.y * h;
      const ex = (1.0 - ePart.x) * w;
      const ey = ePart.y * h;
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
    }
  });
  ctx.stroke();
  ctx.restore();

  // 5. SYNAPTIC PACKETS RUNNING FROM WRIST TO FINGERTIPS
  // This animates micro light signals traversing the skeleton, representing communication flow
  ctx.save();
  const communicationPaths = [
    [0, 1, 2, 3, 4],    // Thumb pathway
    [0, 5, 6, 7, 8],    // Index pathway
    [0, 9, 10, 11, 12], // Middle pathway
    [0, 13, 14, 15, 16],// Ring pathway
    [0, 17, 18, 19, 20] // Pinky pathway
  ];

  communicationPaths.forEach((path) => {
    // Interpolate a sliding position based on time
    const duration = 1800;
    const progress = (time % duration) / duration;
    const segments = path.length - 1;
    const targetSeg = Math.min(segments - 1, Math.floor(progress * segments));
    const localT = (progress * segments) % 1.0;

    const ptStart = hand[path[targetSeg]];
    const ptEnd = hand[path[targetSeg + 1]];
    if (ptStart && ptEnd) {
      const sx = (1.0 - ptStart.x) * w;
      const sy = ptStart.y * h;
      const ex = (1.0 - ptEnd.x) * w;
      const ey = ptEnd.y * h;

      const px = sx + (ex - sx) * localT;
      const py = sy + (ey - sy) * localT;

      // Draw traveling telemetry packet spark with glow
      ctx.fillStyle = '#ffffff';
      ctx.shadowBlur = 12;
      ctx.shadowColor = '#22d3ee';
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(px, py, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  ctx.restore();

  // 6. ALL 21 ACTIVE RETICLE JOINT NODES MAPPED SCIENTIFICALLY
  // Gives each joint a calibrated reticle compass with precise name tags and local registers
  const ANATOMICAL_LABELS: { [key: number]: string } = {
    0: 'W_CTR',
    1: 'T_CMC', 2: 'T_MCP', 3: 'T_IP', 4: 'T_TIP',
    5: 'I_MCP', 6: 'I_PIP', 7: 'I_DIP', 8: 'I_TIP',
    9: 'M_MCP', 10: 'M_PIP', 11: 'M_DIP', 12: 'M_TIP',
    13: 'R_MCP', 14: 'R_PIP', 15: 'R_DIP', 16: 'R_TIP',
    17: 'P_MCP', 18: 'P_PIP', 19: 'P_DIP', 20: 'P_TIP'
  };

  ctx.save();
  hand.forEach((joint: any, jidx: number) => {
    if (joint) {
      const jx = (1.0 - joint.x) * w;
      const jy = joint.y * h;

      // Color logic indicating finger channels
      let jColor = '#22d3ee'; // default cyan
      if (jidx >= 1 && jidx <= 4) jColor = '#3b82f6';   // thumb blue
      if (jidx >= 5 && jidx <= 8) jColor = '#10b981';   // index emerald
      if (jidx >= 9 && jidx <= 12) jColor = '#c084fc';  // middle purple
      if (jidx >= 13 && jidx <= 16) jColor = '#f472b6'; // ring pink
      if (jidx >= 17 && jidx <= 20) jColor = '#fb923c'; // pinky orange
      if (jidx === 0) jColor = '#ef4444';               // wrist crimson

      // Glowing central node core
      ctx.fillStyle = jColor;
      ctx.shadowBlur = 8;
      ctx.shadowColor = jColor;
      ctx.beginPath();
      ctx.arc(jx, jy, 4.0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Rotating mechanical alignment brackets
      ctx.strokeStyle = jColor + '8a';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(jx, jy, 7.5, (time / 350 + jidx) % (Math.PI * 2), (time / 350 + jidx + 2.5) % (Math.PI * 2));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(jx, jy, 7.5, (time / 350 + jidx + Math.PI) % (Math.PI * 2), (time / 350 + jidx + Math.PI + 2.5) % (Math.PI * 2));
      ctx.stroke();

      // Precision Reticle Coordinate Ring
      ctx.strokeStyle = jColor + '25';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.arc(jx, jy, 12, 0, Math.PI * 2);
      ctx.stroke();

      // Draw tiny cross tick marks for technical fidelity
      ctx.strokeStyle = jColor + '50';
      ctx.beginPath();
      ctx.moveTo(jx - 14, jy); ctx.lineTo(jx - 10, jy);
      ctx.moveTo(jx + 10, jy); ctx.lineTo(jx + 14, jy);
      ctx.moveTo(jx, jy - 14); ctx.lineTo(jx, jy - 10);
      ctx.moveTo(jx, jy + 10); ctx.lineTo(jx, jy + 14);
      ctx.stroke();

      // Dynamic anatomical tag offset cleanly displayed
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = 'bold 5px "JetBrains Mono", monospace';
      ctx.letterSpacing = '0.5px';
      ctx.textAlign = 'left';
      ctx.fillText(ANATOMICAL_LABELS[jidx] || `ND_${jidx}`, jx + 16, jy - 4);

      // Micro Z-depth status indicator
      ctx.fillStyle = jColor + 'dd';
      ctx.font = '4px "JetBrains Mono", monospace';
      ctx.fillText(`z:${joint.z !== undefined ? joint.z.toFixed(3) : '0.000'}`, jx + 16, jy + 3);
    }
  });
  ctx.restore();

  // wristNode is already defined above
  const thumbTip = hand[4];
  const indexTip = hand[8];
  const middleTip = hand[12];
  const ringTip = hand[16];
  const pinkyTip = hand[20];

  const mxWrist = wristNode ? (1.0 - wristNode.x) * w : 0;
  const myWrist = wristNode ? wristNode.y * h : 0;

  const mxThumb = thumbTip ? (1.0 - thumbTip.x) * w : 0;
  const myThumb = thumbTip ? thumbTip.y * h : 0;
  const mxIndex = indexTip ? (1.0 - indexTip.x) * w : 0;
  const myIndex = indexTip ? indexTip.y * h : 0;
  const mxMiddle = middleTip ? (1.0 - middleTip.x) * w : 0;
  const myMiddle = middleTip ? middleTip.y * h : 0;
  const mxRing = ringTip ? (1.0 - ringTip.x) * w : 0;
  const myRing = ringTip ? ringTip.y * h : 0;
  const mxPinky = pinkyTip ? (1.0 - pinkyTip.x) * w : 0;
  const myPinky = pinkyTip ? pinkyTip.y * h : 0;

  // 7. EXPLICIT FINGERTIP NAIL PRECISION CRITICAL TARGETING SCROLL TARGETS
  const drawNailTarget = (cx: number, cy: number, color: string, isContact: boolean) => {
    ctx.save();
    // Glowing crescent arc representing nail telemetry
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, -Math.PI * 0.75, -Math.PI * 0.25);
    ctx.stroke();

    // Crosshair target metrics
    ctx.strokeStyle = isContact ? '#ef4444' : 'rgba(34, 211, 238, 0.65)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy);
    ctx.lineTo(cx + 13, cy);
    ctx.moveTo(cx, cy - 13);
    ctx.lineTo(cx, cy + 13);
    ctx.stroke();

    // Secondary concentric tech circle
    ctx.strokeStyle = color + '22';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.stroke();

    // Diagonal target notches mirroring modern military sights
    const ndSq = 6.5;
    ctx.beginPath();
    // tl
    ctx.moveTo(cx - ndSq, cy - ndSq - 2);
    ctx.lineTo(cx - ndSq, cy - ndSq);
    ctx.lineTo(cx - ndSq - 2, cy - ndSq);
    // tr
    ctx.moveTo(cx + ndSq, cy - ndSq - 2);
    ctx.lineTo(cx + ndSq, cy - ndSq);
    ctx.lineTo(cx + ndSq + 2, cy - ndSq);
    // bl
    ctx.moveTo(cx - ndSq, cy + ndSq + 2);
    ctx.lineTo(cx - ndSq, cy + ndSq);
    ctx.lineTo(cx - ndSq - 2, cy + ndSq);
    // br
    ctx.moveTo(cx + ndSq, cy + ndSq + 2);
    ctx.lineTo(cx + ndSq, cy + ndSq);
    ctx.lineTo(cx + ndSq + 2, cy + ndSq);
    ctx.stroke();

    ctx.restore();
  };

  const isContact = isCurrentlyPinching;
  if (thumbTip) drawNailTarget(mxThumb, myThumb, '#3b82f6', isContact);
  if (indexTip) drawNailTarget(mxIndex, myIndex, isContact ? '#ef4444' : '#10b981', isContact);
  if (middleTip) drawNailTarget(mxMiddle, myMiddle, '#c084fc', false);
  if (ringTip) drawNailTarget(mxRing, myRing, '#f472b6', false);
  if (pinkyTip) drawNailTarget(mxPinky, myPinky, '#fb923c', false);

  // 8. LUXURIOUS TELEMETRY BENTO LABEL CARDS (GLASSMORPHIC)
  const drawFingerLabel = (cx: number, cy: number, label: string, color: string, feature: string, fingerNode: any) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 5.0, 0, 2 * Math.PI);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, 9.0, 0, 2 * Math.PI);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, 14.0, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.globalAlpha = 1.0;

    const tx = cx + 22;
    const ty = cy - 14;
    
    // We compute exact details for coordinates label to display extreme tracking precision
    const xCoord = fingerNode ? fingerNode.x.toFixed(3) : '0.000';
    const yCoord = fingerNode ? fingerNode.y.toFixed(3) : '0.000';
    const coordinateRow = `LOC: [${xCoord}, ${yCoord}]`;

    const lWidth1 = ctx.measureText(`• ${label}`).width;
    const lWidth2 = ctx.measureText(feature).width;
    const lWidth3 = ctx.measureText(coordinateRow).width;
    const textWidth = Math.max(lWidth1, lWidth2, lWidth3) + 20;
    const cardH = 34;

    // Outer Glass-box container
    ctx.fillStyle = 'rgba(11, 16, 28, 0.94)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(tx, ty, textWidth, cardH, 4);
    } else {
      ctx.rect(tx, ty, textWidth, cardH);
    }
    ctx.fill();
    ctx.stroke();

    // Side accent tag line
    ctx.fillStyle = color;
    ctx.fillRect(tx, ty + 5, 2.5, cardH - 10);

    // Write text details in elegant JetBrains Mono
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, tx + 10, ty + 11);
    
    ctx.font = '7.5px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText(feature, tx + 10, ty + 20);

    ctx.font = '6.5px "JetBrains Mono", monospace';
    ctx.fillStyle = color + 'dd';
    ctx.fillText(coordinateRow, tx + 10, ty + 29);

    ctx.restore();
  };

  // 9. WIRED CONNECTIVITY PLASMA STREAM GESTURE LIGHTNINGS
  // Web 1: Pinch (Thumb - Index) with high-density glowing arcing lightning strings
  ctx.save();
  if (thumbTip && indexTip) {
    if (isCurrentlyPinching) {
      // Bold core energy beams
      ctx.beginPath();
      ctx.moveTo(mxIndex, myIndex);
      ctx.lineTo(mxThumb, myThumb);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Layered broad halo emissions
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.22)';
      ctx.lineWidth = 14;
      ctx.stroke();

      // Energetic high-frequency plasma filament oscillation
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      const segments = 12;
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const bx = mxIndex + (mxThumb - mxIndex) * t;
        const by = myIndex + (myThumb - myIndex) * t;
        // Apply perpendicular sinusoidal offset representing high voltage arc
        const offsetMag = Math.sin(time / 45 + s * 1.5) * 6;
        const angle = Math.atan2(myThumb - myIndex, mxThumb - mxIndex) + Math.PI / 2;
        const arcX = bx + Math.cos(angle) * offsetMag;
        const arcY = by + Math.sin(angle) * offsetMag;

        if (s === 0) ctx.moveTo(arcX, arcY);
        else ctx.lineTo(arcX, arcY);
      }
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(mxIndex, myIndex);
      ctx.lineTo(mxThumb, myThumb);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  ctx.restore();

  // Web 2: Scroll (Index - Middle)
  if (middleTip) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mxIndex, myIndex);
    ctx.lineTo(mxMiddle, myMiddle);
    if (isScrollingActive) {
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(192, 132, 252, 0.25)';
      ctx.lineWidth = 14;
      ctx.stroke();

      // Wave-filament animation
      ctx.strokeStyle = '#f3e8ff';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      const segments = 10;
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const bx = mxIndex + (mxMiddle - mxIndex) * t;
        const by = myIndex + (myMiddle - myIndex) * t;
        const offsetMag = Math.cos(time / 50 + s * 1.2) * 5;
        const angle = Math.atan2(myMiddle - myIndex, mxMiddle - mxIndex) + Math.PI / 2;
        if (s === 0) ctx.moveTo(bx + Math.cos(angle) * offsetMag, by + Math.sin(angle) * offsetMag);
        else ctx.lineTo(bx + Math.cos(angle) * offsetMag, by + Math.sin(angle) * offsetMag);
      }
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Web 3: Zoom (Thumb - Middle)
  if (middleTip) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mxThumb, myThumb);
    ctx.lineTo(mxMiddle, myMiddle);
    if (isZoomingActive) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.lineWidth = 14;
      ctx.stroke();

      // Energy filament
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      const segments = 10;
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const bx = mxThumb + (mxMiddle - mxThumb) * t;
        const by = myThumb + (myMiddle - myThumb) * t;
        const offsetMag = Math.sin(time / 50 + s * 1.2) * 5;
        const angle = Math.atan2(myMiddle - myThumb, mxMiddle - mxThumb) + Math.PI / 2;
        if (s === 0) ctx.moveTo(bx + Math.cos(angle) * offsetMag, by + Math.sin(angle) * offsetMag);
        else ctx.lineTo(bx + Math.cos(angle) * offsetMag, by + Math.sin(angle) * offsetMag);
      }
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Web 4: Middle - Ring (Dashed system link)
  if (middleTip && ringTip) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mxMiddle, myMiddle);
    ctx.lineTo(mxRing, myRing);
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.22)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Web 5: Ring - Pinky (Dashed system link)
  if (ringTip && pinkyTip) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mxRing, myRing);
    ctx.lineTo(mxPinky, myPinky);
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.22)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Render fingertip HUD labels with precision coordinates
  if (thumbTip) drawFingerLabel(mxThumb, myThumb, 'THUMB', '#3b82f6', `ACTION CELL | SENSOR: ${thumbFlex}%`, thumbTip);
  if (indexTip) {
    const indexColor = isCurrentlyPinching ? '#ef4444' : '#10b981';
    const indexFeature = isCurrentlyPinching ? '[COMMANDS CLICKED]' : `CURSOR ROUTE | FLEX: ${indexFlex}%`;
    drawFingerLabel(mxIndex, myIndex, 'INDEX', indexColor, indexFeature, indexTip);
  }
  if (middleTip) {
    let mFeature = `GESTURE SECTOR | FLEX: ${middleFlex}%`;
    let mColor = '#c084fc';
    if (isScrollingActive) {
      mFeature = `⇅ SCROLL STREAMING [${middleFlex}%]`;
      mColor = '#f472b6';
    } else if (isZoomingActive) {
      mFeature = `🔍 ZOOM EXPANDING [${middleFlex}%]`;
      mColor = '#fbcfe8';
    }
    drawFingerLabel(mxMiddle, myMiddle, 'MIDDLE', mColor, mFeature, middleTip);
  }
  if (ringTip) drawFingerLabel(mxRing, myRing, 'RING', '#f472b6', `GRID RESOLVER | FLEX: ${ringFlex}%`, ringTip);
  if (pinkyTip) drawFingerLabel(mxPinky, myPinky, 'PINKY', '#fb923c', `SYSTEM RECON | FLEX: ${pinkyFlex}%`, pinkyTip);

  // 10. WRIST ADVANCED OBITAL GYROSCOPE HUD & ELBOW TRACKER
  if (wristNode) {
    // Core Biometrics and Accessories Analyzer
    const wristTelemetry = analyzeWrist(hand, canvas, video, isPalmFront);
    drawWristTelemetryHUD(ctx, hand, wristTelemetry, w, h);

    // Dynamic Upper Arm and Elbow Joint Contour Finder
    drawElbowTelemetryHUD(ctx, hand, isRightHand ? elbowTelemetry : leftElbowTelemetry, w, h);

    ctx.save();
    // Complex rotating telemetry scope orbiting the wrist
    const breatheRate = Math.sin(time / 160) * 2;
    const innerRadius = 32 + breatheRate;
    const outerRadius = 45 + breatheRate;

    // Use pre-calculated elbow telemetry
    drawElbowTelemetryHUD(ctx, hand, elbowTelemetry, w, h);

    // Rotate the outer tick ring based on time
    ctx.save();
    ctx.translate(mxWrist, myWrist);
    ctx.rotate(time / 600);
    
    // Draw 12 compass notches representing 360 degree space
    ctx.strokeStyle = wristVelocity > 15 ? 'rgba(239, 68, 68, 0.45)' : 'rgba(34, 211, 238, 0.4)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.rotate(Math.PI / 6);
      ctx.moveTo(outerRadius - 4, 0);
      ctx.lineTo(outerRadius, 0);
      ctx.stroke();
    }
    ctx.restore();

    // Dotted guide ring
    ctx.strokeStyle = wristVelocity > 15 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 211, 238, 0.2)';
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(mxWrist, myWrist, innerRadius, 0, 2 * Math.PI);
    ctx.stroke();

    // Velocity direct vector line
    if (wristVelocity > 1.5) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(mxWrist, myWrist);
      ctx.lineTo(mxWrist - wristDirection.x * 28, myWrist + wristDirection.y * 28);
      ctx.stroke();

      // Precision micro cross on arrowhead
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(mxWrist - wristDirection.x * 28, myWrist + wristDirection.y * 28, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Advanced biomechanics HUD console card (matching Bento console style)
    const cardH = 34;
    const cardW = 210;
    const cxLabel = mxWrist - cardW / 2;
    const cyLabel = myWrist + 55;

    ctx.fillStyle = 'rgba(11, 16, 28, 0.95)';
    
    // If back of hand faces camera, color the stroke orange/red as an alert
    const cardBorderColor = !isPalmFront 
      ? 'rgba(249, 115, 22, 0.75)' 
      : (wristVelocity > 15 ? 'rgba(239, 68, 68, 0.7)' : 'rgba(34, 211, 238, 0.55)');
      
    ctx.strokeStyle = cardBorderColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(cxLabel, cyLabel, cardW, cardH, 4);
    } else {
      ctx.rect(cxLabel, cyLabel, cardW, cardH);
    }
    ctx.fill();
    ctx.stroke();

    // Side warning indicator flag
    if (!isPalmFront) {
      const warningFlash = Math.sin(time / 140) > 0 ? '#f97316' : '#ffffff';
      ctx.fillStyle = warningFlash;
      ctx.fillRect(cxLabel + 6, cyLabel + 6, 3, cardH - 12);
    } else if (wristVelocity > 15) {
      const warningFlash = Math.sin(time / 100) > 0 ? '#ef4444' : '#ffffff';
      ctx.fillStyle = warningFlash;
      ctx.fillRect(cxLabel + 6, cyLabel + 6, 3, cardH - 12);
    } else {
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(cxLabel + 6, cyLabel + 6, 3, cardH - 12);
    }

    ctx.font = 'bold 8px "JetBrains Mono", monospace';
    ctx.fillStyle = !isPalmFront 
      ? '#fb923c' 
      : (wristVelocity > 15 ? '#f87171' : '#34d399');
    ctx.textAlign = 'left';

    // 1st Row metrics
    const cleanVel = wristVelocity.toFixed(1);
    const orientationLabel = !isPalmFront ? 'BACK_REVERSE' : 'PALM_FRONT';
    ctx.fillText(`${handedness.toUpperCase()}_HAND | ${orientationLabel}`, cxLabel + 14, cyLabel + 11);

    // 2nd Row metrics
    ctx.font = '6px "JetBrains Mono", monospace';
    if (!isPalmFront) {
      ctx.fillStyle = '#fb923c';
      ctx.fillText('BYPASS ACTIVE: ACCIDENTAL GESTURE FILTER ON', cxLabel + 14, cyLabel + 20);
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillText(`WRIST_CTR: ${cleanVel}px/s | DAMP: ACTIVE`, cxLabel + 14, cyLabel + 20);
    }

    // 3rd Row metrics (3D coordinate Yaw, Pitch, Roll & Z-depth)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    const zDepth = (wristNode.z || 0).toFixed(3);
    ctx.fillText(`YAW: ${yaw}° | PITCH: ${pitch}° | ROLL: ${roll}° | Z:${zDepth}`, cxLabel + 14, cyLabel + 28);

    ctx.restore();
  }

  // 9.5 PERSPECTIVE 3D MATRIX RESOLVER GIMBAL (Top Right Tracker Overlay Box)
  if (has3DDetails && handActive) {
    ctx.save();
    
    // Placement anchoring
    const gSize = 40; // visual radius
    const gX = w - 85;
    const gY = 85;

    // Outer grid card background (Bento grid style matching)
    ctx.fillStyle = 'rgba(11, 16, 28, 0.90)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(gX - 55, gY - 55, 110, 110, 8);
    } else {
      ctx.rect(gX - 55, gY - 55, 110, 110);
    }
    ctx.fill();
    ctx.stroke();

    // Dynamic rotation grid sphere (Holographic guide lines)
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.08)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(gX, gY, gSize, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gX, gY, gSize * 0.6, 0, Math.PI * 2);
    ctx.stroke();

    // Projecting Orthogonal Hand Axes (X, Y, Z orthogonal rotation columns)
    const lx0 = (1.0 - pt0.x) * w;
    const lx5 = (1.0 - pt5.x) * w;
    const s17x = (1.0 - pt17.x) * w;
    const s0_z = pt0.z || 0;
    const s5_z = pt5.z || 0;
    const s17y = pt17.y * h;
    const s0_y = pt0.y * h;
    const s5_y = pt5.y * h;
    const s17_z = pt17.z || 0;

    const ux = lx5 - lx0;
    const uy = s5_y - s0_y;
    const uz = (s5_z - s0_z) * w;

    const vx = s17x - lx0;
    const vy = s17y - s0_y;
    const vz = (s17_z - s0_z) * w;

    const uLen = Math.hypot(ux, uy);
    const eyUnit = uLen > 0.001 ? { x: ux / uLen, y: uy / uLen, z: uz / w } : { x: 0, y: -1, z: 0 };
    
    // 2. Local Z axis (the normal)
    const ezUnit = normalRay;

    // 3. Local X axis (orthogonal component = ey x ez)
    const exUnit = {
      x: eyUnit.y * ezUnit.z - eyUnit.z * ezUnit.y,
      y: eyUnit.z * ezUnit.x - eyUnit.x * ezUnit.z,
      z: eyUnit.x * ezUnit.y - eyUnit.y * ezUnit.x
    };

    // Axis sizes
    const L = gSize * 0.85;

    // Draw X-axis in Red: Hand Lateral
    const xEnd = { x: gX + exUnit.x * L, y: gY + exUnit.y * L };
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(gX, gY);
    ctx.lineTo(xEnd.x, xEnd.y);
    ctx.stroke();
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 7px "JetBrains Mono", monospace';
    ctx.fillText('X', xEnd.x + 3, xEnd.y + 2);

    // Draw Y-axis in Green: Fingers Direction
    const yEnd = { x: gX + eyUnit.x * L, y: gY + eyUnit.y * L };
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(gX, gY);
    ctx.lineTo(yEnd.x, yEnd.y);
    ctx.stroke();
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 7px "JetBrains Mono", monospace';
    ctx.fillText('Y', yEnd.x + 3, yEnd.y + 2);

    // Draw Z-axis in Cyan: Normal direction
    const zEnd = { x: gX + ezUnit.x * L, y: gY + ezUnit.y * L };
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(gX, gY);
    ctx.lineTo(zEnd.x, zEnd.y);
    ctx.stroke();
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 7px "JetBrains Mono", monospace';
    ctx.fillText('Z', zEnd.x + 3, zEnd.y + 2);

    // Labels
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.font = 'bold 6px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('3D MATRIX GIMBAL', gX, gY - gSize - 3);

    ctx.fillStyle = isPalmFront ? '#06b6d4' : '#f97316';
    ctx.fillText(handOrientationLabel, gX, gY + gSize + 8);

    ctx.restore();

    // 9.6 DYNAMIC REAL-TIME KINETIC HAND POSE ESTIMATOR (Holographic HUD Card - Top Left)
    ctx.save();
    const getPoseName = () => {
      const tOpen = thumbFlex < 35;
      const iOpen = indexFlex < 30;
      const mOpen = middleFlex < 30;
      const rOpen = ringFlex < 30;
      const pOpen = pinkyFlex < 30;

      const tClosed = thumbFlex > 65;
      const iClosed = indexFlex > 65;
      const mClosed = middleFlex > 65;
      const rClosed = ringFlex > 65;
      const pClosed = pinkyFlex > 65;

      if (!isPalmFront) {
        return 'REVERSE SCAN [ALERT]';
      }
      if (tOpen && iOpen && mOpen && rOpen && pOpen) {
        return 'OPEN PALM';
      }
      if (tClosed && iClosed && mClosed && rClosed && pClosed) {
        return 'CLOSED FIST';
      }
      if (iOpen && mOpen && rClosed && pClosed) {
        return 'PEACE / VICTORY';
      }
      if (iOpen && pOpen && mClosed && rClosed) {
        return 'ROCK ON (METAL)';
      }
      if (iOpen && mClosed && rClosed && pClosed) {
        return 'POINTING TARGET';
      }
      if (tOpen && iClosed && mClosed && rClosed && pClosed) {
        return 'THUMBS UP';
      }
      if (isCurrentlyPinching) {
        return 'COMMAND PINCH';
      }
      return 'KINETIC TRANSITION';
    };

    const activePose = getPoseName();

    const hX = 15;
    const hY = 15;
    const hW = 145;
    const hH = 92;

    // Outer Glass-box container
    ctx.fillStyle = 'rgba(11, 16, 28, 0.90)';
    ctx.strokeStyle = isPalmFront ? 'rgba(34, 211, 238, 0.4)' : 'rgba(249, 115, 22, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(hX, hY, hW, hH, 6);
    } else {
      ctx.rect(hX, hY, hW, hH);
    }
    ctx.fill();
    ctx.stroke();

    // Side accent tag line
    ctx.fillStyle = isPalmFront ? '#06b6d4' : '#f97316';
    ctx.fillRect(hX, hY + 6, 2.5, hH - 12);

    // Title label in JetBrains Mono
    ctx.font = 'bold 7.5px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'left';
    ctx.fillText('KINETIC ANALYZER', hX + 10, hY + 11);

    // Active Pose display
    ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
    ctx.fillStyle = isPalmFront ? '#06b6d4' : '#fb923c';
    ctx.fillText(activePose, hX + 10, hY + 22);

    // Mini divider line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(hX + 10, hY + 27);
    ctx.lineTo(hX + hW - 10, hY + 27);
    ctx.stroke();

    // Finger list
    const fingers = [
      { name: 'THU', val: Math.round(thumbFlex), color: '#3b82f6' },
      { name: 'IDX', val: Math.round(indexFlex), color: isCurrentlyPinching ? '#ef4444' : '#10b981' },
      { name: 'MID', val: Math.round(middleFlex), color: '#c084fc' },
      { name: 'RNG', val: Math.round(ringFlex), color: '#f472b6' },
      { name: 'PNK', val: Math.round(pinkyFlex), color: '#fb923c' }
    ];

    let fyStart = hY + 37;
    fingers.forEach(f => {
      ctx.font = '7px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillText(f.name, hX + 10, fyStart);

      const barX = hX + 32;
      const barY = fyStart - 5;
      const barW = 75;
      const barH = 4.0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fillRect(barX, barY, barW, barH);

      const fillW = (Math.max(0, Math.min(100, f.val)) / 100) * barW;
      ctx.fillStyle = f.color;
      ctx.fillRect(barX, barY, fillW, barH);

      ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
      ctx.fillStyle = f.color + 'dd';
      ctx.fillText(`${f.val}%`, hX + 112, fyStart);

      fyStart += 9;
    });

    ctx.restore();
  }
};

  // Trigger drawing sequence for both dominant and secondary hands
  if (hand && hand.length > 0) {
    drawSpecificHand(hand, true, handedness);
  }
  if (leftHandLandmarks && leftHandLandmarks.length > 0) {
    drawSpecificHand(leftHandLandmarks, false, handedness === 'Right' ? 'Left' : 'Right');
  }

  // Bottom scroll/zoom visual indicators
  if (isScrollingActive) {
    ctx.save();
    ctx.fillStyle = 'rgba(192, 132, 252, 0.16)';
    ctx.fillRect(12, h - 35, 150, 24);
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(12, h - 35, 150, 24);
    ctx.fillStyle = '#f3e8ff';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText('⇅ GESTURE SCROLL', 20, h - 19);
    ctx.restore();
  }

  if (isZoomingActive) {
    ctx.save();
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.fillRect(12, h - 35, 150, 24);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(12, h - 35, 150, 24);
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText('🔍 GESTURE ZOOM', 20, h - 19);
    ctx.restore();
  }

  ctx.restore();
}
