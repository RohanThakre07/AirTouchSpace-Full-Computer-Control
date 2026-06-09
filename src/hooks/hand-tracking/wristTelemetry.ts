import { Position } from '../../types';

export interface WristTelemetryData {
  deviation: number;        // Radial vs Ulnar lateral bending in degrees
  flexion: number;          // Flexion/Extension in degrees
  forearmAngle: number;     // Extrapolated angle of the forearm relative to the screen
  accessoryType: 'RED_BAND' | 'DARK_BAND' | 'METAL_BAND' | 'SKIN' | 'UNKNOWN';
  accessoryLabel: string;
  accessoryColor: { r: number; g: number; b: number };
  intensity: number;        // Signal intensity/reflection
  scanX: number;            // Screen coordinates of the forearm scan point
  scanY: number;            // Screen coordinates of the forearm scan point
}

// Keep a simple sliding window of color detections to stabilize classification
let colorHistory: { r: number; g: number; b: number }[] = [];
let stableAccessory: string = 'CALIBRATING';
let stableType: 'RED_BAND' | 'DARK_BAND' | 'METAL_BAND' | 'SKIN' | 'UNKNOWN' = 'UNKNOWN';

// Helpler to convert RGB to HSL for precise, light-invariant color sorting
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

export function analyzeWrist(
  hand: any[],
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  isPalmFront: boolean
): WristTelemetryData {
  // Landmark index 0 is the Wrist.
  // Landmark index 9 is Middle Finger MCP joint (center knuckle).
  // Landmark index 5 is Index Finger MCP, 17 is Pinky MCP.
  const pt0 = hand && hand[0];
  const pt9 = hand && hand[9];
  const pt5 = hand && hand[5];
  const pt17 = hand && hand[17];

  const w = canvas.width;
  const h = canvas.height;

  // Defaults
  const defaults: WristTelemetryData = {
    deviation: 0,
    flexion: 0,
    forearmAngle: -90,
    accessoryType: 'UNKNOWN',
    accessoryLabel: 'SENSOR OFF',
    accessoryColor: { r: 0, g: 0, b: 0 },
    intensity: 0,
    scanX: 0,
    scanY: 0
  };

  if (!pt0) {
    colorHistory = [];
    stableType = 'UNKNOWN';
    stableAccessory = 'CALIBRATING SCANNER...';
    return defaults;
  }

  // Screen space points
  const wx = (1.0 - pt0.x) * w;
  const wy = pt0.y * h;

  let kx = wx;
  let ky = wy - 100; // fallback pointing upward
  if (pt9) {
    kx = (1.0 - pt9.x) * w;
    ky = pt9.y * h;
  }

  // 1. FOREARM DIRECTION EXTRAPOLATION
  // The forearm unit vector projects directly backwards from point 9 to point 0.
  const fdx = wx - kx;
  const fdy = wy - ky;
  const fdist = Math.hypot(fdx, fdy);
  
  let ux = 0;
  let uy = 1; // pointing down
  if (fdist > 0.001) {
    ux = fdx / fdist;
    uy = fdy / fdist;
  }

  const armAngleRad = Math.atan2(uy, ux);
  const forearmAngleDeg = Math.round(armAngleRad * (180 / Math.PI));

  // 2. RADIAL / ULNAR DEVIATION COMPUTATION
  // Deviation is the angle of the hand plane (from pt0 to pt9) 
  // relative to the wrist-joint base axis (line between knuckles pt5 and pt17).
  let deviationDeg = 0;
  if (pt5 && pt17) {
    const k5x = (1.0 - pt5.x) * w;
    const k5y = pt5.y * h;
    const k17x = (1.0 - pt17.x) * w;
    const k17y = pt17.y * h;

    // Normal to the knuckle-line
    const kdx = k17x - k5x;
    const kdy = k17y - k5y;
    const klen = Math.hypot(kdx, kdy);
    if (klen > 0.1) {
      // Perpendicular vector to knuckle line (points along hand length)
      const nkx = -kdy / klen;
      const nky = kdx / klen;

      // Project the forearm direction vector (ux, uy) onto this knuckle lateral line
      // This tells us if the forearm is tilted sideways in ulnar vs radial direction
      const dotLateral = ux * (kdx / klen) + uy * (kdy / klen);
      deviationDeg = Math.round(dotLateral * 90); // Scale to degrees of deflection
    }
  }

  // 3. WRIST JOINT FLEXION & EXTENSION
  // We approximate flexion/extension based on the relative Z-distance and 
  // the distance foreshortening between knuckles and wrist.
  let flexionDeg = 0;
  if (pt9) {
    const dz = (pt9.z || 0) - (pt0.z || 0);
    // Project normal angle
    flexionDeg = Math.round(dz * 250); // Approximated angle in degrees
    if (!isPalmFront) {
      flexionDeg = -flexionDeg;
    }
  }

  // 4. KINETIC MULTI-POINT SCANNING STRIP down the Forearm
  // Instead of scanning a single static pixel, we scan 20 coordinate points starting close 
  // to the wrist joint and running down the forearm line (e.g. 15 to 80 pixels out)
  // to dynamically locate and snap tightly onto any high-vibrancy wearable ribbon, thread or watch!
  let scanX = Math.round(wx + ux * 28);
  let scanY = Math.round(wy + uy * 28);
  let detectedR = 0;
  let detectedG = 0;
  let detectedB = 0;
  let intensity = 0;
  let accessoryType: 'RED_BAND' | 'DARK_BAND' | 'METAL_BAND' | 'SKIN' | 'UNKNOWN' = 'SKIN';
  let accessoryLabel = 'BIOLOGICAL INTENSE SKIN';

  const ctx = canvas.getContext('2d');
  if (ctx) {
    let bestScanX = scanX;
    let bestScanY = scanY;
    let bestR = 120, bestG = 100, bestB = 90;
    let highestRedScore = -1;
    let foundRed = false;

    // Scan 20 steps down the forearm logic to capture Kalava threads at any height
    const steps = 18;
    const startDist = 12;
    const endDist = Math.max(45, Math.min(85, fdist * 0.6));
    const stepSize = (endDist - startDist) / steps;

    for (let i = 0; i <= steps; i++) {
      const dist = startDist + i * stepSize;
      const sx = Math.round(wx + ux * dist);
      const sy = Math.round(wy + uy * dist);

      if (sx >= 1 && sx < w - 1 && sy >= 1 && sy < h - 1) {
        try {
          // Keep sample radius small for fine thread detection
          const sampleRadius = 1;
          const sampleSize = 3;
          const imgData = ctx.getImageData(sx - sampleRadius, sy - sampleRadius, sampleSize, sampleSize);
          const d = imgData.data;

          let rSum = 0, gSum = 0, bSum = 0, count = 0;
          for (let k = 0; k < d.length; k += 4) {
            rSum += d[k];
            gSum += d[k + 1];
            bSum += d[k + 2];
            count++;
          }

          if (count > 0) {
            const rAvg = Math.round(rSum / count);
            const gAvg = Math.round(gSum / count);
            const bAvg = Math.round(bSum / count);
            const hsl = rgbToHsl(rAvg, gAvg, bAvg);

            // True Red Kalava thread has high saturation, Hue strictly red (0/360 area)
            // Skin tone is typically Hue 14-35 with moderate Saturation 15-40%.
            // Kalava has high vibrant red Hue (H < 14 or H > 346) and Saturation > 38%
            const isRedHue = hsl.h < 15 || hsl.h > 345;
            const isRedVibrant = hsl.s > 36 && hsl.l > 12 && hsl.l < 75;

            if (isRedHue && isRedVibrant) {
              const redScore = hsl.s * (1.0 - Math.min(hsl.h > 180 ? 360 - hsl.h : hsl.h, 15) / 15);
              if (redScore > highestRedScore) {
                highestRedScore = redScore;
                bestScanX = sx;
                bestScanY = sy;
                bestR = rAvg;
                bestG = gAvg;
                bestB = bAvg;
                foundRed = true;
              }
            }

            // Fallback to middle distance forearm coordinate if no high-vibrancy Red is found
            if (!foundRed && Math.abs(dist - (startDist + endDist) / 2) < stepSize * 1.5) {
              bestScanX = sx;
              bestScanY = sy;
              bestR = rAvg;
              bestG = gAvg;
              bestB = bAvg;
            }
          }
        } catch (e) {
          // ignore index errors
        }
      }
    }

    scanX = bestScanX;
    scanY = bestScanY;
    detectedR = bestR;
    detectedG = bestG;
    detectedB = bestB;
    intensity = Math.round((detectedR + detectedG + detectedB) / 3);

    // Filter color update sequence
    colorHistory.push({ r: detectedR, g: detectedG, b: detectedB });
    if (colorHistory.length > 8) {
      colorHistory.shift();
    }

    const avgR = colorHistory.reduce((s, c) => s + c.r, 0) / colorHistory.length;
    const avgG = colorHistory.reduce((s, c) => s + c.g, 0) / colorHistory.length;
    const avgB = colorHistory.reduce((s, c) => s + c.b, 0) / colorHistory.length;

    const finalHsl = rgbToHsl(avgR, avgG, avgB);

    // Apply strict calibrated classifications for Kalava, Dark watch and metal
    const isRedC = (finalHsl.h < 16 || finalHsl.h > 344) && finalHsl.s > 34 && finalHsl.l > 12 && finalHsl.l < 75;
    const isDarkW = finalHsl.l < 26;
    const isMetalCh = finalHsl.s < 20 && finalHsl.l > 64;

    if (isRedC) {
      accessoryType = 'RED_BAND';
      accessoryLabel = 'RED SACRED THREAD / BAND LOCKED';
    } else if (isDarkW) {
      accessoryType = 'DARK_BAND';
      accessoryLabel = 'DARK WEARABLE WATCH LINK';
    } else if (isMetalCh) {
      accessoryType = 'METAL_BAND';
      accessoryLabel = 'CHROMATIC METALLIC CHASSIS';
    } else {
      accessoryType = 'SKIN';
      accessoryLabel = 'BIOLOGICAL INTENSE SKINREAD';
    }

    stableType = accessoryType;
    stableAccessory = accessoryLabel;
  }

  return {
    deviation: deviationDeg,
    flexion: flexionDeg,
    forearmAngle: forearmAngleDeg,
    accessoryType: stableType,
    accessoryLabel: stableAccessory,
    accessoryColor: { r: detectedR, g: detectedG, b: detectedB },
    intensity,
    scanX,
    scanY
  };
}

export function drawWristTelemetryHUD(
  ctx: CanvasRenderingContext2D,
  hand: any[],
  tel: WristTelemetryData,
  w: number,
  h: number
) {
  const pt0 = hand && hand[0];
  if (!pt0) return;

  const time = Date.now();
  const wx = (1.0 - pt0.x) * w;
  const wy = pt0.y * h;

  // 1. DRAW ESTIMATED FOREARM VECTOR AND BONES IN DEEP PURPLE/CYAN
  const armLen = 80;
  // Direction angle
  const rad = (tel.forearmAngle * Math.PI) / 180;
  const armEndX = wx + Math.cos(rad) * armLen;
  const armEndY = wy + Math.sin(rad) * armLen;

  ctx.save();
  // Drawing the arm skeleton projection
  const gradient = ctx.createLinearGradient(wx, wy, armEndX, armEndY);
  gradient.addColorStop(0, 'rgba(34, 211, 238, 0.7)'); // Cyan
  gradient.addColorStop(1, 'rgba(168, 85, 247, 0.1)'); // Fading Purple
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 6.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(armEndX, armEndY);
  ctx.stroke();

  // Dotted bone structure line
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.0;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(armEndX, armEndY);
  ctx.stroke();
  ctx.restore();

  // 2. DRAW WRIST CHROMATIC ACCESSORY SCANNER OVERLAY
  if (tel.scanX > 0 && tel.scanY > 0) {
    ctx.save();
    
    // Choose theme color based on detected wrist band
    let colorHex = '#22d3ee'; // default cyan
    if (tel.accessoryType === 'RED_BAND') colorHex = '#f87171'; // red
    else if (tel.accessoryType === 'DARK_BAND') colorHex = '#a78bfa'; // violet
    else if (tel.accessoryType === 'METAL_BAND') colorHex = '#38bdf8'; // sky

    // Scanning crosshair bracket centered on wrist band
    const sSize = 14;
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 1.5;

    // Drawing square corner ticks
    // Top-left
    ctx.beginPath();
    ctx.moveTo(tel.scanX - sSize, tel.scanY - sSize + 5);
    ctx.lineTo(tel.scanX - sSize, tel.scanY - sSize);
    ctx.lineTo(tel.scanX - sSize + 5, tel.scanY - sSize);
    ctx.stroke();
    // Top-right
    ctx.beginPath();
    ctx.moveTo(tel.scanX + sSize, tel.scanY - sSize + 5);
    ctx.lineTo(tel.scanX + sSize, tel.scanY - sSize);
    ctx.lineTo(tel.scanX + sSize - 5, tel.scanY - sSize);
    ctx.stroke();
    // Bottom-left
    ctx.beginPath();
    ctx.moveTo(tel.scanX - sSize, tel.scanY + sSize - 5);
    ctx.lineTo(tel.scanX - sSize, tel.scanY + sSize);
    ctx.lineTo(tel.scanX - sSize + 5, tel.scanY + sSize);
    ctx.stroke();
    // Bottom-right
    ctx.beginPath();
    ctx.moveTo(tel.scanX + sSize, tel.scanY + sSize - 5);
    ctx.lineTo(tel.scanX + sSize, tel.scanY + sSize);
    ctx.lineTo(tel.scanX + sSize - 5, tel.scanY + sSize);
    ctx.stroke();

    // Rotating micro-ring
    ctx.translate(tel.scanX, tel.scanY);
    ctx.rotate(time / 400);
    ctx.strokeStyle = `${colorHex}44`;
    ctx.lineWidth = 0.8;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(0, 0, sSize - 2, 0, 2 * Math.PI);
    ctx.stroke();

    ctx.restore();

    // Scan Label near wrist
    ctx.save();
    ctx.font = 'bold 7px "JetBrains Mono", monospace';
    ctx.fillStyle = tel.accessoryType === 'RED_BAND' ? '#ef4444' : 'rgba(255, 255, 255, 0.75)';
    ctx.textAlign = 'left';
    ctx.shadowColor = '#000000';
    ctx.shadowBlur = 4;
    ctx.fillText(`${tel.accessoryType === 'RED_BAND' ? '● ' : ''}ACCESSORY_SCAN: ${tel.accessoryLabel}`, tel.scanX + 18, tel.scanY + 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillText(`RGB: [r:${tel.accessoryColor.r} g:${tel.accessoryColor.g} b:${tel.accessoryColor.b}] INT:${tel.intensity}`, tel.scanX + 18, tel.scanY + 11);
    ctx.restore();
  }

  // 3. SPECIALIZED WRIST FLOATING DEVIATION RADAR
  // Draw a radar widget right above the wrist showing radial and ulnar deviation.
  ctx.save();
  const radX = wx - 75;
  const radY = wy - 65;
  const radR = 18;

  // Radar circular scope
  ctx.fillStyle = 'rgba(11, 16, 28, 0.88)';
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.3)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(radX, radY, radR, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();

  // Grid tick marks
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
  ctx.beginPath();
  ctx.moveTo(radX - radR, radY); ctx.lineTo(radX + radR, radY);
  ctx.moveTo(radX, radY - radR); ctx.lineTo(radX, radY + radR);
  ctx.stroke();

  // Radar needle sweep pointing inside the angle deflection range (ulnar vs radial)
  const angleOfNeedle = -Math.PI / 2 + (tel.deviation * Math.PI) / 180;
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(radX, radY);
  ctx.lineTo(radX + Math.cos(angleOfNeedle) * (radR - 3), radY + Math.sin(angleOfNeedle) * (radR - 3));
  ctx.stroke();

  // Draw end pivot point dot
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(radX + Math.cos(angleOfNeedle) * (radR - 3), radY + Math.sin(angleOfNeedle) * (radR - 3), 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Radar descriptors
  ctx.save();
  ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.textAlign = 'right';
  ctx.fillText('WRIST_DEVIATION', radX - 22, radY - 4);
  const sideLabel = tel.deviation > 3 ? 'ULNAR SIDEWAY' : tel.deviation < -3 ? 'RADIAL SIDEWAY' : 'CENTERED AXIS';
  ctx.fillStyle = '#22d3ee';
  ctx.fillText(`${tel.deviation}° [${sideLabel}]`, radX - 22, radY + 4);
  ctx.restore();
}
