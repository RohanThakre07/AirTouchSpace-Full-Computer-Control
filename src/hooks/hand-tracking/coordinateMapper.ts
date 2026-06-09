import { Position } from '../../types';

/**
 * Calculates finger flexion percentages (0 to 100) based on palm length.
 */
export function calculateFlexions(hand: any[], palmLength: number) {
  const getFlexion = (tipIdx: number, mcpIdx: number) => {
    const tipP = hand[tipIdx];
    const mcpP = hand[mcpIdx];
    if (!tipP || !mcpP || palmLength <= 0.001) return 0;
    const dist = Math.hypot(tipP.x - mcpP.x, tipP.y - mcpP.y);
    const ratio = dist / palmLength;
    return Math.max(0, Math.min(100, Math.round(((1.6 - ratio) / 1.2) * 100)));
  };

  return {
    thumbFlex: getFlexion(4, 2),
    indexFlex: getFlexion(8, 5),
    middleFlex: getFlexion(12, 9),
    ringFlex: getFlexion(16, 13),
    pinkyFlex: getFlexion(20, 17)
  };
}

/**
 * Adapts the symmetric center and bounds of the workspace on postural changes.
 */
export function processAdaptiveWorkspace(
  xNorm: number,
  yNorm: number,
  workspaceCenterX: number,
  workspaceCenterY: number,
  halfRangeX: number,
  halfRangeY: number,
  recalibratePending: boolean,
  addLog: (msg: string) => void
) {
  let cx = workspaceCenterX;
  let cy = workspaceCenterY;
  let rx = halfRangeX;
  let ry = halfRangeY;
  let calibrated = false;

  if (recalibratePending) {
    cx = xNorm;
    cy = yNorm;
    rx = 0.22;
    ry = 0.22;
    calibrated = true;
    addLog(`Workspace center calibrated to current hand coordinates (${xNorm.toFixed(2)}, ${yNorm.toFixed(2)}).`);
  } else {
    // Update center points to align slowly with long-term postural shifts
    cx = cx * 0.9995 + xNorm * 0.0005;
    cy = cy * 0.9992 + yNorm * 0.0008;
  }

  // Strict safety limits for center coordinates to avoid running off camera space
  cx = Math.max(0.40, Math.min(0.60, cx));
  cy = Math.max(0.35, Math.min(0.55, cy));

  const distX = Math.abs(xNorm - cx);
  const distY = Math.abs(yNorm - cy);

  // Expand range symmetrically if hand reaches outward
  if (distX > rx) {
    rx = rx * 0.85 + distX * 0.15;
  }
  if (distY > ry) {
    ry = ry * 0.85 + distY * 0.15;
  }

  // Gently decay back toward default comfort range
  const decayRate = 0.0004;
  rx = rx * (1.0 - decayRate) + 0.22 * decayRate;
  ry = ry * (1.0 - decayRate) + 0.22 * decayRate;

  // Safe boundaries floors & caps
  rx = Math.max(0.08, Math.min(0.38, rx));
  ry = Math.max(0.08, Math.min(0.38, ry));

  return {
    centerX: cx,
    centerY: cy,
    halfRangeX: rx,
    halfRangeY: ry,
    calibrated
  };
}

/**
 * Translates and scales normalized positions to screen-mapped factors using sensitivity.
 */
export function getMappedCoordinates(
  xNorm: number,
  yNorm: number,
  minXNorm: number,
  maxXNorm: number,
  minYNorm: number,
  maxYNorm: number,
  sensitivity: number
): { xMapped: number; yMapped: number } {
  const dynamicRangeX = Math.max(0.12, maxXNorm - minXNorm);
  const dynamicRangeY = Math.max(0.12, maxYNorm - minYNorm);

  let xMapped = (xNorm - minXNorm) / dynamicRangeX;
  let yMapped = (yNorm - minYNorm) / dynamicRangeY;

  // Apply workspace sensitivity around the 0.5 center anchor
  xMapped = 0.5 + (xMapped - 0.5) * sensitivity;
  yMapped = 0.5 + (yMapped - 0.5) * sensitivity;

  return {
    xMapped: Math.max(0, Math.min(1, xMapped)),
    yMapped: Math.max(0, Math.min(1, yMapped))
  };
}

/**
 * Applies flight acceleration to cursor movements based on sweep velocity.
 */
export function applyPointerAcceleration(
  targetX: number,
  targetY: number,
  smoothX: number,
  smoothY: number,
  dt: number,
  enable: boolean
): Position {
  if (!enable || dt <= 0.001) {
    return { x: targetX, y: targetY };
  }

  const dxPrev = targetX - smoothX;
  const dyPrev = targetY - smoothY;
  const dist = Math.hypot(dxPrev, dyPrev);
  const vel = dist / dt;

  if (vel > 150) {
    const speedMultiplier = Math.min(3.5, 1.0 + (vel - 150) * 0.0035);
    let accX = smoothX + dxPrev * speedMultiplier;
    let accY = smoothY + dyPrev * speedMultiplier;

    return {
      x: Math.max(0, Math.min(window.innerWidth, accX)),
      y: Math.max(0, Math.min(window.innerHeight, accY))
    };
  }

  return { x: targetX, y: targetY };
}

/**
 * Applies fine sub-pixel jitter shielding to stabilize slow-pointing movements.
 */
export function applyJitterShield(
  finalX: number,
  finalY: number,
  smoothX: number,
  smoothY: number,
  dt: number,
  enable: boolean
): Position {
  if (!enable || dt <= 0.001) {
    return { x: finalX, y: finalY };
  }

  const noiseDist = Math.hypot(finalX - smoothX, finalY - smoothY);
  const frameSpeed = noiseDist / dt;

  if (frameSpeed < 20) {
    if (noiseDist < 0.2) {
      return { x: smoothX, y: smoothY };
    } else if (noiseDist < 2.0) {
      return {
        x: smoothX * 0.10 + finalX * 0.90,
        y: smoothY * 0.10 + finalY * 0.90
      };
    }
  }

  return { x: finalX, y: finalY };
}

/**
 * Pulls cursor coordinates magnetically toward nearby clickable DOM elements.
 */
export function applyMagneticSnapping(
  smoothX: number,
  smoothY: number,
  clickables: Array<{ rect: DOMRect; centerX: number; centerY: number }>,
  magnetAssist: boolean,
  isClickFreezeActive: boolean
): Position {
  if (!magnetAssist || clickables.length === 0) {
    return { x: smoothX, y: smoothY };
  }

  let closestTarget: { centerX: number; centerY: number; dist: number } | null = null;
  const maxSnapDist = 55;

  for (const c of clickables) {
    const d = Math.hypot(smoothX - c.centerX, smoothY - c.centerY);
    if (d < maxSnapDist) {
      if (!closestTarget || d < closestTarget.dist) {
        closestTarget = { centerX: c.centerX, centerY: c.centerY, dist: d };
      }
    }
  }

  if (closestTarget) {
    const snapProgress = 1.0 - (closestTarget.dist / maxSnapDist);
    const pullFactor = Math.pow(snapProgress, 1.4) * 0.42;
    const activePull = isClickFreezeActive ? Math.min(0.94, pullFactor * 2.3) : pullFactor;

    return {
      x: smoothX * (1 - activePull) + closestTarget.centerX * activePull,
      y: smoothY * (1 - activePull) + closestTarget.centerY * activePull
    };
  }

  return { x: smoothX, y: smoothY };
}
