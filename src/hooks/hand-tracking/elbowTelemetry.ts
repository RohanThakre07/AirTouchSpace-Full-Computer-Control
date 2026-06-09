import { Position } from '../../types';

export interface ElbowTelemetryData {
  elbowX: number;           // Calculated X screen coordinate of the elbow joint
  elbowY: number;           // Calculated Y screen coordinate of the elbow joint
  bendingAngle: number;     // Extrapolated angle of the elbow joint (e.g. 90 deg, 120 deg)
  confidence: number;       // Detection confidence score (0.0 to 1.0)
  isLockActive: boolean;    // Is the elbow optical tracker locked onto a physical elbow contour
  forearmLength: number;    // Extrapolated length of forearm in pixels
  upperArmAngle: number;    // Guessed angle of the upper arm
  predictiveReasoning: string; // The logic currently driving the position
  calibratedSkinColor: { h: number; s: number; l: number }; // Calibrated HSL values of skin
  meshPoints: { x: number; y: number; active: boolean }[]; // Precise detection web points
  shoulderX?: number;       // Predicted or anchored shoulder X
  shoulderY?: number;       // Predicted or anchored shoulder Y
}

// 2D Exponential smoothing for the elbow coordinate to prevent jitter
let smoothRightElbowX: number | null = null;
let smoothRightElbowY: number | null = null;
let smoothLeftElbowX: number | null = null;
let smoothLeftElbowY: number | null = null;
const SMOOTHING_FACTOR = 0.22; // Responsive yet stable lowpass filter

// Helper to convert RGB to HSL for precise, light-invariant color sorting
function rgbToHsl(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return {
    h: h * 360, // 0 to 360 degrees
    s: s * 100, // 0 to 100 %
    l: l * 100  // 0 to 100 %
  };
}

/**
 * Searches and scans the canvas for the physical elbow contour/bend starting from the wrist
 * and moving along the forearm direction.
 */
export function analyzeElbow(
  hand: any[],
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  forearmAngleDeg: number,
  isPalmFront: boolean,
  shoulderAnchor: { x: number, y: number, confidence: number } | undefined,
  elbowAnchor: { x: number, y: number, confidence: number } | undefined,
  faceLandmarks?: any[],
  isRightHand: boolean = true
): ElbowTelemetryData {
  const pt0 = hand && hand[0]; // Wrist
  const pt9 = hand && hand[9]; // Middle MCP

  const w = canvas.width;
  const h = canvas.height;

  const defaults: ElbowTelemetryData = {
    elbowX: 0,
    elbowY: 0,
    bendingAngle: 180,
    confidence: 0,
    isLockActive: false,
    forearmLength: 0,
    upperArmAngle: 90,
    predictiveReasoning: 'Idle',
    calibratedSkinColor: { h: 22, s: 35, l: 50 },
    meshPoints: [],
    shoulderX: shoulderAnchor?.x,
    shoulderY: shoulderAnchor?.y
  };

  if (!pt0) {
    if (isRightHand) {
      smoothRightElbowX = null;
      smoothRightElbowY = null;
    } else {
      smoothLeftElbowX = null;
      smoothLeftElbowY = null;
    }
    return defaults;
  }

  // 1. Get wrist coordinates in screen space
  const wx = (1.0 - pt0.x) * w;
  const wy = pt0.y * h;
  
  // Use kinematic projection: Shoulder to Wrist vector
  let estX = wx;
  let estY = wy - 200; // Default estimate if no shoulder
  
  // Need handDist for silhouette scan later
  let kx = wx;
  let ky = wy - 100;
  if (pt9) {
    kx = (1.0 - pt9.x) * w;
    ky = pt9.y * h;
  }
  const fdx = wx - kx;
  const fdy = wy - ky;
  const handDist = Math.hypot(fdx, fdy);
  
  // Re-calculate ux, uy for skin sampling/mesh
  let ux = 0;
  let uy = 1;
  if (handDist > 0.001) {
    ux = fdx / handDist;
    uy = fdy / handDist;
  }
  const armAngleRad = Math.atan2(uy, ux);
  
  if (shoulderAnchor && shoulderAnchor.confidence > 0.4) {
      // If we have a shoulder, the elbow is best approximated between shoulder and wrist
      // Assuming forearm is ~30% of total arm length, upper arm ~40%...
      const dx = wx - shoulderAnchor.x;
      const dy = wy - shoulderAnchor.y;
      
      // Assume elbow is near the midpoint, biased towards shoulder
      estX = shoulderAnchor.x + dx * 0.45;
      estY = shoulderAnchor.y + dy * 0.45;
  }

  // Use any low-to-mid confidence elbow anchor to improve our kinematic estimate!
  if (elbowAnchor && elbowAnchor.confidence > 0.15) {
      const wElbow = Math.min(1.0, elbowAnchor.confidence * 1.5);
      estX = estX * (1 - wElbow) + elbowAnchor.x * wElbow;
      estY = estY * (1 - wElbow) + elbowAnchor.y * wElbow;
  }
  
  // Determine the default expected forearm length for scan
  let baseForearmLength = handDist * 4.2;
  if (baseForearmLength < 100) baseForearmLength = 160;
  if (baseForearmLength > 480) baseForearmLength = 480;

  const hasStrongSkeletonElbow = elbowAnchor && elbowAnchor.confidence > 0.5;

  let bestX = estX;
  let bestY = estY;
  let opticalLockCount = 0;
  let predictiveReasoning = 'Kinematic Projection';

  if (hasStrongSkeletonElbow) {
    bestX = elbowAnchor.x;
    bestY = elbowAnchor.y;
    opticalLockCount = elbowAnchor.confidence > 0.8 ? 50 : 35;
    predictiveReasoning = 'Skeleton Joint Anchor';
  } else if (shoulderAnchor && shoulderAnchor.confidence > 0.6) {
    predictiveReasoning = 'Skeleton Kinematic Anchor';
    opticalLockCount = shoulderAnchor.confidence > 0.9 ? 50 : 20;
  }

  // 2. DYNAMIC SKIN COLOR PROFILE CALIBRATION & FULL IMAGE BUFFER
  let refHue = 22;
  let refSat = 35;
  let refLight = 50;
  let calibrationLock = false;
  let imgDataBytes: Uint8ClampedArray | null = null;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    try {
      imgDataBytes = ctx.getImageData(0, 0, w, h).data;
      
      // Stochastic grid sampling around the wrist base to find true skin profile
      const samplePoints = [
        { d: 35, o: -8 }, { d: 35, o: 0 }, { d: 35, o: 8 },
        { d: 55, o: -10 }, { d: 55, o: 0 }, { d: 55, o: 10 },
        { d: 75, o: -12 }, { d: 75, o: 0 }, { d: 75, o: 12 },
      ];
      
      let validSamples = 0;
      let sumH = 0, sumS = 0, sumL = 0;
      const perx = -uy; const pery = ux; // Perpendicular to arm
      
      samplePoints.forEach(pt => {
        const sx = Math.round(wx + ux * pt.d + perx * pt.o);
        const sy = Math.round(wy + uy * pt.d + pery * pt.o);
        
        if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
          const idx = (sy * w + sx) * 4;
          const r = imgDataBytes![idx];
          const g = imgDataBytes![idx+1];
          const b = imgDataBytes![idx+2];
          const a = imgDataBytes![idx+3];
          
          if (a > 0) {
            const hsl = rgbToHsl(r, g, b);
            if (hsl.s > 5 && hsl.l > 8 && hsl.l < 95) {
              const isOutlier = ((hsl.h < 15 || hsl.h > 340) && hsl.s > 48) || hsl.l < 10;
              if (!isOutlier) { 
                sumH += hsl.h; sumS += hsl.s; sumL += hsl.l;
                validSamples++;
              }
            }
          }
        }
      });
      
      if (validSamples > 3) {
        refHue = sumH / validSamples;
        refSat = sumS / validSamples;
        refLight = sumL / validSamples;
        calibrationLock = true;
      }
    } catch(e) {}
  }

  // Helper skin-likeness test against the cached buffer
  const isSkinSafe = (x: number, y: number): boolean => {
    if (!imgDataBytes) return false;
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || px >= w || py < 0 || py >= h) return false;
    
    const idx = (py * w + px) * 4;
    const r = imgDataBytes[idx];
    const g = imgDataBytes[idx+1];
    const b = imgDataBytes[idx+2];
    
    // ENHANCED SKIN HEURISTICS: Robust in low-light/red-shift environments
    if (r < 30 || r < g * 0.9) return false;
    
    const hsl = rgbToHsl(r, g, b);
    let hDiff = Math.abs(hsl.h - refHue);
    if (hDiff > 180) hDiff = 360 - hDiff;
    
    const sDiff = Math.abs(hsl.s - refSat);
    const lDiff = Math.abs(hsl.l - refLight);

    const matchesCalibration = hDiff < 48 && sDiff < 55 && lDiff < 65;
    const isSkinFallback = (hsl.h >= 0 && hsl.h <= 75) && hsl.s > 4 && hsl.s < 92 && hsl.l > 6 && hsl.l < 97;
    const rgbSkinTest = (r > 70 && g > 25 && b > 10 && r > b && (r - g) > 5);

    return (matchesCalibration || isSkinFallback || rgbSkinTest) && hsl.l > 4 && hsl.l < 98;
  };

  // 3. PRECISION KINEMATIC & SILHOUETTE ANALYZER
  // Avoid running the expensive pixel search if we already have a strong skeleton lock
  if (imgDataBytes && !hasStrongSkeletonElbow && (!shoulderAnchor || shoulderAnchor.confidence < 0.9)) {
      const numRays = 160; // Hyper-density radial sampling
      const sweepRange = Math.PI * 2.0; // OMNIDIRECTIONAL 360-DEGREE SCAN
      const startAngle = 0;
      const angleStep = sweepRange / numRays;
      
      const skinDistances: number[] = new Array(numRays).fill(0);
      const boundaryHits: boolean[] = new Array(numRays).fill(false);
      let absoluteApexDist = 0;
      
      for (let r = 0; r < numRays; r++) {
         const rayAngle = startAngle + r * angleStep;
         const rx = Math.cos(rayAngle);
         const ry = Math.sin(rayAngle);
         
         const maxDist = Math.max(250, Math.min(850, handDist * 20.0));
         let currentDist = 32; 
         let validSkinDist = 0;
         let consecutiveNonSkin = 0;

         while (currentDist < maxDist) {
            const sx = Math.round(wx + rx * currentDist);
            const sy = Math.round(wy + ry * currentDist);
            
            if (sx < 2 || sx >= w - 2 || sy < 2 || sy >= h - 2) {
               if (consecutiveNonSkin < 15) {
                 validSkinDist = currentDist;
                 boundaryHits[r] = true;
               }
               break; 
            }
            
            if (isSkinSafe(sx, sy)) {
               consecutiveNonSkin = 0;
               validSkinDist = currentDist;
            } else {
               consecutiveNonSkin++;
               if (consecutiveNonSkin > 24) break; 
            }
            currentDist += 4;
         }
         skinDistances[r] = validSkinDist;
         if (validSkinDist > absoluteApexDist) absoluteApexDist = validSkinDist;
      }

      // Advanced Circular Curvature Peak Analyzer
      let maxScore = -1;
      let apexIdx = -1;

      for (let i = 0; i < numRays; i++) {
        const getDist = (idx: number) => skinDistances[(idx + numRays) % numRays];
        
        const smoothed = (
          getDist(i-3) + getDist(i-2)*2 + getDist(i-1)*3 + 
          getDist(i)*4 + 
          getDist(i+1)*3 + getDist(i+2)*2 + getDist(i+3)
        ) / 16;
        
        const diffFromExpected = Math.abs(smoothed - baseForearmLength);
        const anatomicalMatch = 1.0 - Math.min(1.0, diffFromExpected / (baseForearmLength * 1.5));
        
        const rayAngle = startAngle + i * angleStep;
        const angDiff = Math.abs(Math.atan2(Math.sin(rayAngle - armAngleRad), Math.cos(rayAngle - armAngleRad)));
        const directionalBias = 1.0 + Math.max(0, (Math.PI - angDiff) / Math.PI * 0.5);

        const pointiness = (getDist(i) > getDist(i-8) && getDist(i) > getDist(i+8)) ? 1.8 : 1.0;
        const reliability = boundaryHits[(i + numRays) % numRays] ? 0.5 : 1.0;
        
        const finalScore = smoothed * (0.7 + anatomicalMatch * 1.6) * pointiness * reliability * directionalBias;

        if (finalScore > maxScore && smoothed > 70) {
          maxScore = finalScore;
          apexIdx = i;
        }
      }

      if (apexIdx !== -1) {
        const getDist = (idx: number) => skinDistances[(idx + numRays) % numRays];
        let preciseIdx = apexIdx;
        
        const s0 = getDist(apexIdx - 1);
        const s1 = getDist(apexIdx);
        const s2 = getDist(apexIdx + 1);
        const dFactor = (s0 - 2 * s1 + s2);
        if (Math.abs(dFactor) > 0.05) {
          preciseIdx += (s0 - s2) / (2 * dFactor);
        }

        const peakAngle = startAngle + preciseIdx * angleStep;
        const peakDist = skinDistances[apexIdx];
        
        if (boundaryHits[apexIdx]) {
           let hitCount = 0, hitSumAngle = 0;
           for(let j=Math.max(0, apexIdx-10); j<Math.min(numRays, apexIdx+10); j++) {
             if(boundaryHits[j]) { hitCount++; hitSumAngle += (startAngle + j*angleStep); }
           }
           const exitAngle = hitCount > 0 ? hitSumAngle / hitCount : peakAngle;
           
           const projectDist = Math.max(peakDist, baseForearmLength * 1.0);
           bestX = wx + Math.cos(exitAngle) * projectDist;
           bestY = wy + Math.sin(exitAngle) * projectDist;
           opticalLockCount = 4;
           predictiveReasoning = 'Mass Exit Vectoring';
        } else {
           bestX = wx + Math.cos(peakAngle) * (peakDist - 15);
           bestY = wy + Math.sin(peakAngle) * (peakDist - 15);
           opticalLockCount = 40; 
           predictiveReasoning = 'Physical Peak Lock';
        }
      } else {
        bestX = estX;
        bestY = estY;
        predictiveReasoning = 'Kinematic Heuristic';
      }
  }

  // Retrieve current active smoothed coordinate for calculation
  let smoothElbowX = isRightHand ? smoothRightElbowX : smoothLeftElbowX;
  let smoothElbowY = isRightHand ? smoothRightElbowY : smoothLeftElbowY;

  // Adaptive smoothing
  const dynamicSmoothing = opticalLockCount > 20 ? 0.55 : 0.25;

  if (smoothElbowX === null || smoothElbowY === null) {
    smoothElbowX = bestX;
    smoothElbowY = bestY;
  } else {
    smoothElbowX = smoothElbowX + (bestX - smoothElbowX) * dynamicSmoothing;
    smoothElbowY = smoothElbowY + (bestY - smoothElbowY) * dynamicSmoothing;
  }

  // Propagate updated coordinate back to persistent local buffers
  if (isRightHand) {
    smoothRightElbowX = smoothElbowX;
    smoothRightElbowY = smoothElbowY;
  } else {
    smoothLeftElbowX = smoothElbowX;
    smoothLeftElbowY = smoothElbowY;
  }

  // 5. COMPUTING ACCURATE ELBOW BENDING (JOINT FLEXION)
  const vForearmX = wx - smoothElbowX;
  const vForearmY = wy - smoothElbowY;
  const finalForearmLen = Math.hypot(vForearmX, vForearmY);

  // 4. GENERATE PRECISE CONFORMING MESH (SILHOUETTE-WRAPPING)
  const meshPoints: { x: number; y: number; active: boolean }[] = [];
  if (imgDataBytes && finalForearmLen > 15) {
    const rows = 24; // Extremely high density along the arm
    const cols = 12; // High resolution width sampling
    const dx = vForearmX / finalForearmLen;
    const dy = vForearmY / finalForearmLen;
    const perx = -dy; // Perpendicular unit vector
    const pery = dx;  
    
    let lastLeft = -25;
    let lastRight = 25;

    for (let r = 0; r < rows; r++) {
      const progAlong = r / (rows - 1);
      const pxBase = smoothElbowX + (vForearmX * (1 - progAlong));
      const pyBase = smoothElbowY + (vForearmY * (1 - progAlong));
      
      const maxScan = Math.max(70, finalForearmLen * 0.55);
      let leftFound = lastLeft;
      let rightFound = lastRight;
      
      for (let d = 0; d < maxScan; d += 3) {
         if (!isSkinSafe(pxBase + perx * -d, pyBase + pery * -d)) {
            leftFound = -d; break;
         }
      }
      for (let d = 0; d < maxScan; d += 3) {
         if (!isSkinSafe(pxBase + perx * d, pyBase + pery * d)) {
            rightFound = d; break;
         }
      }

      lastLeft = lastLeft * 0.4 + leftFound * 0.6;
      lastRight = lastRight * 0.4 + rightFound * 0.6;
      
      for (let c = 0; c < cols; c++) {
        const progAcross = c / (cols - 1);
        const offset = lastLeft + (lastRight - lastLeft) * progAcross;
        const px = pxBase + perx * offset;
        const py = pyBase + pery * offset;
        
        meshPoints.push({ 
          x: px, 
          y: py, 
          active: isSkinSafe(px, py)
        });
      }
    }
  }

  // Project typical human anatomical shoulder posture
  let virtualShoulderX = w / 2;
  let virtualShoulderY = h + 130; 

  if (faceLandmarks && faceLandmarks.length > 10) {
    const nose = faceLandmarks[1];
    const top = faceLandmarks[10];
    const chin = faceLandmarks[152];
    
    if (nose && top && chin) {
      const nx = (1.0 - nose.x) * w;
      const ny = nose.y * h;
      const faceHeight = Math.abs(chin.y - top.y) * h;
      
      const shoulderDownOffset = faceHeight * 1.35;
      const shoulderSideOffset = faceHeight * 1.75;
      
      const handRelativeX = wx - nx;
      const sideSign = handRelativeX > 0 ? 1 : -1;
      
      virtualShoulderX = nx + shoulderSideOffset * sideSign;
      virtualShoulderY = ny + shoulderDownOffset;
      
      virtualShoulderX = Math.max(0, Math.min(w, virtualShoulderX));
      virtualShoulderY = Math.max(h * 0.5, Math.min(h + 200, virtualShoulderY));
    }
  }

  let finalShoulderX = virtualShoulderX;
  let finalShoulderY = virtualShoulderY;
  if (shoulderAnchor && shoulderAnchor.confidence > 0.4) {
    finalShoulderX = shoulderAnchor.x;
    finalShoulderY = shoulderAnchor.y;
  }

  const vUpperX = finalShoulderX - smoothElbowX;
  const vUpperY = finalShoulderY - smoothElbowY;

  let bendAngleDeg = 180;
  if (finalForearmLen > 5) {
    const dot = vForearmX * vUpperX + vForearmY * vUpperY;
    const magForearm = finalForearmLen;
    const magUpper = Math.hypot(vUpperX, vUpperY);

    if (magUpper > 5) {
      const cosTheta = Math.max(-1.0, Math.min(1.0, dot / (magForearm * magUpper)));
      bendAngleDeg = Math.round(Math.acos(cosTheta) * (180 / Math.PI));
    }
  }

  const isLockActive = opticalLockCount > 4;
  const confidence = isLockActive ? 0.98 : 0.65;

  return {
    elbowX: Math.round(smoothElbowX),
    elbowY: Math.round(smoothElbowY),
    bendingAngle: bendAngleDeg,
    confidence,
    isLockActive,
    forearmLength: Math.round(finalForearmLen),
    upperArmAngle: Math.round(Math.atan2(vUpperY, vUpperX) * (180 / Math.PI)),
    predictiveReasoning,
    calibratedSkinColor: { h: refHue, s: refSat, l: refLight },
    meshPoints,
    shoulderX: Math.round(finalShoulderX),
    shoulderY: Math.round(finalShoulderY)
  };
}

/**
 * Renders the sophisticated cybernetic HUD indicators for the elbow joint.
 */
export function drawElbowTelemetryHUD(
  ctx: CanvasRenderingContext2D,
  hand: any[],
  tel: ElbowTelemetryData,
  w: number,
  h: number
) {
  const pt0 = hand && hand[0];
  if (!pt0 || tel.elbowX === 0) return;

  const wx = (1.0 - pt0.x) * w;
  const wy = pt0.y * h;
  const time = Date.now();

  const ex = tel.elbowX;
  const ey = tel.elbowY;

  // 0. DRAW SKIN CALIBRATION SAMPLING GRID (Aesthetic check)
  if (tel.calibratedSkinColor && pt0 && hand[5]) {
    ctx.save();
    ctx.strokeStyle = `hsla(${tel.calibratedSkinColor.h}, ${tel.calibratedSkinColor.s}%, ${tel.calibratedSkinColor.l}%, 0.3)`;
    ctx.lineWidth = 1;
    const nux = ((1.0 - hand[5].x) * w - wx) / 50; 
    const nuy = (hand[5].y * h - wy) / 50;
    const dist = Math.hypot(nux, nuy);
    if (dist > 0) {
      const ux = nux / dist;
      const uy = nuy / dist;
      const perx = -uy; const pery = ux;
      
      const samplePoints = [
        { d: 35, o: -8 }, { d: 35, o: 0 }, { d: 35, o: 8 },
        { d: 55, o: -10 }, { d: 55, o: 0 }, { d: 55, o: 10 },
        { d: 75, o: -12 }, { d: 75, o: 0 }, { d: 75, o: 12 },
      ];
      
      samplePoints.forEach(pt => {
        const sx = wx + ux * pt.d + perx * pt.o;
        const sy = wy + uy * pt.d + pery * pt.o;
        ctx.beginPath();
        ctx.arc(sx, sy, 2, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  // 0. DRAW PRECISION FOREARM WEB / MESH
  if (tel.meshPoints.length > 0) {
    ctx.save();
    const pulse = (Math.sin(time / 200) + 1) / 2;
    
    // Hard-coded dimensions from analyzeElbow (24x12)
    const rows = 24;
    const cols = 12;
    
    // Draw connections (horizontal lines across arm)
    ctx.lineWidth = 1.0;
    ctx.setLineDash([]); // Solid lines for high fidelity
    
    for (let r = 0; r < rows; r++) {
      let activeInRow = 0;
      ctx.beginPath();
      for (let c = 0; c < cols; c++) {
        const p = tel.meshPoints[r * cols + c];
        if (p && p.active) {
          if (activeInRow === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
          activeInRow++;
        }
      }
      if (activeInRow > 1) {
        ctx.strokeStyle = `rgba(168, 85, 247, ${0.4 + pulse * 0.2})`;
        ctx.stroke();
      }
    }

    // Draw connection lines (vertical lines down arm)
    for (let c = 0; c < cols; c++) {
      let activeInCol = 0;
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        const p = tel.meshPoints[r * cols + c];
        if (p && p.active) {
          if (activeInCol === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
          activeInCol++;
        }
      }
      if (activeInCol > 1) {
        ctx.strokeStyle = `rgba(34, 211, 238, ${0.35 + pulse * 0.25})`;
        ctx.stroke();
      }
    }

    // Draw individual points (Dots/Crosses)
    tel.meshPoints.forEach((p, idx) => {
      if (!p.active) return;
      
      const dotPulse = (Math.sin(time / 150 + idx * 0.1) + 1) / 2;
      ctx.fillStyle = idx % 5 === 0 ? '#22d3ee' : '#c084fc';
      ctx.globalAlpha = 0.5 + dotPulse * 0.5;
      
      if (idx % 7 === 0) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(time / 300);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-2.5, 0); ctx.lineTo(2.5, 0);
        ctx.moveTo(0, -2.5); ctx.lineTo(0, 2.5);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  // 1. DRAW ELBOW SCAN AREA TARGET GRID (Aesthetic Cybernetic Circle + Focus Reticle)
  ctx.save();

  // Highlight color based on tracker lock confidence
  const statusColor = tel.isLockActive ? '#c084fc' : 'rgba(168, 85, 247, 0.4)'; // glowing amethyst purple

  // Outer lock ring
  ctx.strokeStyle = statusColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(ex, ey, 15, 0, 2 * Math.PI);
  ctx.stroke();

  // Dotted secondary sweep radar ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 0.8;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(ex, ey, 24, 0, 2 * Math.PI);
  ctx.stroke();

  // Multi-angle target ticks
  ctx.restore();
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(time / 800);
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.moveTo(11, 0);
    ctx.lineTo(16, 0);
  }
  ctx.stroke();
  ctx.restore();

  // 2. DRAW ULTRASONIC RANGE SINK-LINE (Wrist to Elbow connector bone)
  ctx.save();
  const boneGrad = ctx.createLinearGradient(wx, wy, ex, ey);
  boneGrad.addColorStop(0, 'rgba(34, 211, 238, 0.85)'); // Cyan at wrist
  boneGrad.addColorStop(1, 'rgba(168, 85, 247, 0.9)');  // Amethyst purple at elbow
  ctx.strokeStyle = boneGrad;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.restore();

  // 3. CYBER FLOATING TELEMETRY MINI-HUD next to Elbow
  ctx.save();
  const bX = ex + 28;
  const bY = ey - 18;

  // Background blur glass panel for maximum readability and visual polish
  ctx.fillStyle = 'rgba(8, 12, 24, 0.88)';
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(bX, bY, 138, 54, 5);
  } else {
    ctx.rect(bX, bY, 138, 54);
  }
  ctx.fill();
  ctx.stroke();

  // Solid left-edge status bar
  ctx.fillStyle = tel.isLockActive ? '#c084fc' : '#f59e0b';
  ctx.fillRect(bX, bY + 5, 2.5, 44);

  // HUD text labels (JetBrains Mono display)
  ctx.font = 'bold 7px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillText('ELBOW OPTICAL TRACKER', bX + 8, bY + 11);

  ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f5f3ff';
  ctx.fillText(`JOINT_BEND: ${tel.bendingAngle}°`, bX + 8, bY + 23);

  ctx.font = '6.5px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.fillText(`SPAN: ${tel.forearmLength}px  | CONF: ${(tel.confidence * 100).toFixed(0)}%`, bX + 8, bY + 33);
  
  ctx.fillStyle = tel.isLockActive ? '#c084fc' : '#f59e0b';
  ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
  ctx.fillText(`MODE: ${tel.predictiveReasoning.toUpperCase()}`, bX + 8, bY + 42);

  // Mini active blinking heartbeat light
  const isBlink = Math.floor(time / 280) % 2 === 0;
  ctx.fillStyle = tel.isLockActive ? (isBlink ? '#c084fc' : '#4a2082') : '#ea580c';
  ctx.beginPath();
  ctx.arc(bX + 128, bY + 10, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // 4. FLOATING CURVED BENDING VALUE GAUGE OVER JOINT
  ctx.save();
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.22)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  // Draw helper sweep arc
  const sweepStart = (tel.upperArmAngle * Math.PI) / 180;
  const sweepEnd = Math.atan2(wy - ey, wx - ex);
  ctx.arc(ex, ey, 34, sweepStart, sweepEnd, sweepStart > sweepEnd);
  ctx.stroke();

  // Glowing indicator overlay curve
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(ex, ey, 34, sweepStart, sweepEnd, sweepStart > sweepEnd);
  ctx.stroke();

  // 5. SHOULDER HUD (If available)
  if (tel.shoulderX !== undefined && tel.shoulderY !== undefined) {
    const sx = tel.shoulderX;
    const sy = tel.shoulderY;

    // Draw Upper Arm "Bone"
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Shoulder Socket Crosshair
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(sx - 18, sy); ctx.lineTo(sx + 18, sy);
    ctx.moveTo(sx, sy - 18); ctx.lineTo(sx, sy + 18);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 8px "JetBrains Mono", monospace';
    ctx.fillText('PHY_SHOULDER_ANCHOR', sx + 15, sy - 15);
  }

  ctx.restore();
}
