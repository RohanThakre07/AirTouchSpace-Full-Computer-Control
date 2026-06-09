/**
 * AirTouch Biometric Face Rendering Engine v9.0 - Cyber-Intelligence Core
 * Ultra-performance, deeply-connected 3D neural mesh and biometric HUD.
 * 
 * DESIGN SPECIFICATION:
 * - Real-time full 468-point landmark topological correlation.
 * - Dynamic nearest-neighbor spatial index cached for O(N) rendering.
 * - Fully-connected interactive mesh wireframe mimicking hand tracker aesthetics.
 * - Synaptic network pulse fire vectors traversing mesh paths.
 * - Non-overlapping layout design for telemetry bento cards via full-bleed progress gauges.
 * - Dual-state aesthetics: Blue-cyan cybernetic analysis vs Rose-red secure firewalled mask.
 */

import { Position } from '../../types';

export interface DrawFacePipelineProps {
  ctx: CanvasRenderingContext2D;
  faceLandmarks: any[];
  width: number;
  height: number;
  handActive: boolean;
  handNode?: any;
  excludeFace: boolean;
}

// Global cached connection index pairs to keep runtime complexity low and eliminate frame drops.
let cachedFaceConnections: [number, number][] | null = null;

function getFaceConnections(faceLandmarks: any[]): [number, number][] {
  if (cachedFaceConnections && cachedFaceConnections.length > 0) {
    return cachedFaceConnections;
  }

  const connections: [number, number][] = [];
  const K = 3; // Number of nearest neighbors to connect to ensure high mesh density

  for (let i = 0; i < faceLandmarks.length; i++) {
    const pt1 = faceLandmarks[i];
    const dists: { idx: number; d: number }[] = [];
    
    // Find distances to other points to resolve local geographical topology
    for (let j = 0; j < faceLandmarks.length; j++) {
      if (i === j) continue;
      const pt2 = faceLandmarks[j];
      const d = Math.pow(pt1.x - pt2.x, 2) + Math.pow(pt1.y - pt2.y, 2); // Squared Euclidian is faster
      dists.push({ idx: j, d });
    }
    
    dists.sort((a, b) => a.d - b.d);
    
    // Connect to the top K neighbors
    for (let k = 0; k < Math.min(K, dists.length); k++) {
      const neighborIdx = dists[k].idx;
      const start = Math.min(i, neighborIdx);
      const end = Math.max(i, neighborIdx);
      connections.push([start, end]);
    }
  }

  // Remove duplicate lines for double-buffer rendering efficiency
  const uniqueConnections: [number, number][] = [];
  const seen = new Set<string>();
  
  connections.forEach(([s, e]) => {
    const key = `${s}-${e}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueConnections.push([s, e]);
    }
  });

  cachedFaceConnections = uniqueConnections;
  return uniqueConnections;
}

export function drawFacePipeline({
  ctx,
  faceLandmarks,
  width: w,
  height: h,
  handActive,
  handNode,
  excludeFace
}: DrawFacePipelineProps) {
  if (!faceLandmarks || faceLandmarks.length === 0) return;

  const time = Date.now();

  // 1. CHOOSE COLOR PALETTES SUPPORTING THERMAL WARNING VS UNRESTRICTED MODES
  const primaryColor = excludeFace ? '#f87171' : '#22d3ee';   // Rose-red vs Cyan-cyber
  const accentColor = excludeFace ? '#ef4444' : '#10b981';    // Strong threat-red vs Emerald-ok
  const secondaryColor = excludeFace ? '#b91c1c' : '#c084fc'; // Pure crimson vs Iris-violet

  // Calculate face boundaries
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  faceLandmarks.forEach((pt: any) => {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  });

  const cx = (1.0 - (minX + maxX) / 2) * w;
  const cy = ((minY + maxY) / 2) * h;
  const faceW = (maxX - minX) * w;
  const faceH = (maxY - minY) * h;
  const rSize = (faceW + faceH) / 4;

  // 2. BIOMETRIC CALLOUT TELEMETRY CARD GENERATOR (PREVENTS TEXT OVERLAPPING)
  const drawFaceTelemetry = (ptIdx: number, label: string, feature: string, color: string, align: 'left' | 'right' = 'right') => {
    const pt = faceLandmarks[ptIdx];
    if (!pt) return;
    const px = (1.0 - pt.x) * w;
    const py = pt.y * h;
    const dir = align === 'right' ? 1 : -1;
    const ox = 60 * dir;
    const oy = -45;

    ctx.save();
    // Glowing target node
    ctx.fillStyle = color;
    ctx.shadowBlur = 10;
    ctx.shadowColor = color;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Glowing Expansion Wave
    const pulse = (time / 900) % 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1 - pulse;
    ctx.beginPath();
    ctx.arc(px, py, 4 + pulse * 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1.0;

    // Cybernetic linking streamer leg
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + ox * 0.45, py);
    ctx.lineTo(px + ox, py + oy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glass Card Specs
    const cardW = 150;
    const cardH = 46;
    const tx = px + ox + (align === 'left' ? -cardW : 0);
    const ty = py + oy - cardH / 2;

    // Blur Background Base
    ctx.fillStyle = 'rgba(11, 16, 28, 0.94)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(tx, ty, cardW, cardH, 5);
    else ctx.rect(tx, ty, cardW, cardH);
    ctx.fill();
    ctx.stroke();

    // Aesthetic Side Marker
    ctx.fillStyle = color;
    ctx.fillRect(align === 'right' ? tx : tx + cardW - 3, ty + 6, 3, cardH - 12);

    // Render Text cleanly without overlaps
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, tx + 12, ty + 16);
    
    ctx.font = '8px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillText(feature, tx + 12, ty + 28);

    // Safe Progress-bar placement (full-width loop at the very bottom border)
    const barW = cardW - 24;
    const val = (Math.sin(time / 250 + ptIdx) * 0.45 + 0.55);
    ctx.fillStyle = color + '15';
    ctx.fillRect(tx + 12, ty + 36, barW, 2.5);
    ctx.fillStyle = color;
    ctx.fillRect(tx + 12, ty + 36, barW * val, 2.5);

    ctx.restore();
  };

  // 3. DENSE NEURAL MESH CONNECTIONS (LAYER 0) - HIGH-FIDELITY AUTOMATIC TRACING
  ctx.save();
  const connections = getFaceConnections(faceLandmarks);
  
  // Base wireframe lines with customizable grid alpha
  ctx.strokeStyle = excludeFace ? 'rgba(239, 68, 68, 0.12)' : 'rgba(34, 211, 238, 0.18)';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  connections.forEach(([s, e]) => {
    const pt1 = faceLandmarks[s];
    const pt2 = faceLandmarks[e];
    if (pt1 && pt2) {
      const x1 = (1.0 - pt1.x) * w;
      const y1 = pt1.y * h;
      const x2 = (1.0 - pt2.x) * w;
      const y2 = pt2.y * h;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
  });
  ctx.stroke();

  // Synaptic network pulse fire vectors traveling along connections
  ctx.strokeStyle = excludeFace ? 'rgba(239, 68, 68, 0.5)' : 'rgba(34, 211, 238, 0.65)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  const maxSimultaneousPulses = 22;
  for (let p = 0; p < maxSimultaneousPulses; p++) {
    // Deterministic indexing to trigger different routes based on system timers
    const connIdx = Math.floor((time / 1500 + p * 137) % connections.length);
    const conn = connections[connIdx];
    if (conn) {
      const pt1 = faceLandmarks[conn[0]];
      const pt2 = faceLandmarks[conn[1]];
      if (pt1 && pt2) {
        const x1 = (1.0 - pt1.x) * w;
        const y1 = pt1.y * h;
        const x2 = (1.0 - pt2.x) * w;
        const y2 = pt2.y * h;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
    }
  }
  ctx.stroke();
  ctx.restore();

  // 4. MAIN LANDMARK POINT RENDER (LAYER 1)
  ctx.save();
  faceLandmarks.forEach((pt, i) => {
    const px = (1.0 - pt.x) * w;
    const py = pt.y * h;

    // We select visually critical hubs on face structure to draw rich glowing joint units
    const isPrimaryHub = [0, 4, 10, 33, 61, 105, 133, 152, 234, 263, 291, 334, 362, 454].includes(i);

    if (isPrimaryHub) {
      // Dual-glowing joint nodes mirroring premium hand-tracking styles
      ctx.save();
      ctx.fillStyle = primaryColor;
      ctx.shadowBlur = 10;
      ctx.shadowColor = primaryColor;
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = primaryColor + 'cc';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.stroke();

      // Outer targeting brackets
      ctx.strokeStyle = primaryColor + '66';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(px, py, 11, -Math.PI * 0.25, Math.PI * 0.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, 11, Math.PI * 0.75, Math.PI * 1.25);
      ctx.stroke();

      // Mini text labels for deep tech aesthetics
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = '5px "JetBrains Mono", monospace';
      ctx.fillText(`ID:${i}`, px + 12, py - 3);
    } else {
      // Extremely fine, crisp background node dots
      ctx.fillStyle = primaryColor + 'aa';
      ctx.beginPath();
      ctx.arc(px, py, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();

  // 5. ANATOMICAL KEYPATH LOOPS (LAYER 2)
  ctx.save();
  ctx.lineWidth = 1.15;

  const drawContourPath = (indices: number[], contourColor: string, isClosed = true) => {
    ctx.strokeStyle = contourColor;
    ctx.beginPath();
    indices.forEach((idx, idxArr) => {
      const p = faceLandmarks[idx];
      if (p) {
        const px = (1.0 - p.x) * w;
        const py = p.y * h;
        if (idxArr === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    });
    if (isClosed) ctx.closePath();
    ctx.stroke();
  };

  const SILHOUETTE_CHAIN = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  const LIPS_CHAIN_OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
  const LEFT_EYE_CORE = [33, 160, 158, 133, 153, 144];
  const RIGHT_EYE_CORE = [362, 385, 387, 263, 373, 380];
  const LEFT_BROW_CORE = [70, 63, 105, 66, 107];
  const RIGHT_BROW_CORE = [336, 296, 334, 293, 300];

  drawContourPath(SILHOUETTE_CHAIN, primaryColor + '66', true);
  drawContourPath(LEFT_EYE_CORE, accentColor + 'ca', true);
  drawContourPath(RIGHT_EYE_CORE, secondaryColor + 'ca', true);
  drawContourPath(LEFT_BROW_CORE, accentColor + 'a2', false);
  drawContourPath(RIGHT_BROW_CORE, secondaryColor + 'a2', false);
  drawContourPath(LIPS_CHAIN_OUTER, primaryColor + '88', true);
  ctx.restore();

  // 6. ADAPTIVE telemetry CARDS (LAYER 3)
  if (!excludeFace) {
    const eyeDist = Math.hypot(faceLandmarks[133].x - faceLandmarks[362].x, faceLandmarks[133].y - faceLandmarks[362].y);
    const alignmentVal = (100 - eyeDist * 160).toFixed(1);
    const browFlexVal = Math.abs(faceLandmarks[105].y - faceLandmarks[33].y).toFixed(3);

    drawFaceTelemetry(105, 'INTENT_A_BROW_L', `ACTIVE_FLEX: ${browFlexVal}`, accentColor, 'left');
    drawFaceTelemetry(334, 'INTENT_B_BROW_R', `TRACK_STATE: LOCKED`, accentColor, 'right');
    drawFaceTelemetry(133, 'GAZE_VEC_PROX', `ALIGNMENT: ${alignmentVal}%`, secondaryColor, 'left');
    drawFaceTelemetry(0, 'VOCAL_ENVELOPE', `DEC: COMPRESSED_Z`, primaryColor, 'right');
  } else {
    // Alert cards indicating encrypted shield operations
    drawFaceTelemetry(10, 'FIREWALL_LOCKOUT', 'STATE: ENCRYPT_v9.0_SHIELD', '#ef4444', 'right');
    drawFaceTelemetry(152, 'NEURAL_MASKING', 'SYSTEM_GUARD: ON_THREAT', '#ef4444', 'left');
  }

  // 7. PRECISION TARGETING GAZE SIGHT ARCS
  [468, 473].forEach((idx, i) => {
    const p = faceLandmarks[idx];
    if (p) {
      const px = (1.0 - p.x) * w;
      const py = p.y * h;
      const color = i === 0 ? secondaryColor : accentColor;

      ctx.save();
      // Outer Target Reticle
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 15, 0, Math.PI * 2);
      ctx.stroke();

      // Spinning mechanical brackets
      ctx.translate(px, py);
      ctx.rotate(time / 280 * (i === 0 ? 1 : -1));
      ctx.lineWidth = 2.5;
      for (let a = 0; a < 4; a++) {
        ctx.beginPath();
        ctx.arc(0, 0, 19, a * Math.PI / 2, a * Math.PI / 2 + 0.42);
        ctx.stroke();
      }
      ctx.restore();

      // Sighting lasers projecting outwards to outer boundaries
      ctx.save();
      ctx.strokeStyle = color + '2e';
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 0.8;
      const projectionAngle = (i === 0 ? -0.12 : 0.12) + Math.sin(time / 700) * 0.04;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(projectionAngle) * 125, py + Math.sin(projectionAngle) * 125);
      ctx.stroke();
      ctx.restore();
    }
  });

  // 8. SCI-FI OVERLAY CORE STATUS HUD (BANNER OVERLAY)
  ctx.save();
  const hudWidth = 390;
  const hudHeight = 36;
  const hx = cx - hudWidth / 2;
  const hy = 20;

  // Render high-tech blurred console background
  ctx.fillStyle = 'rgba(11, 16, 28, 0.95)';
  ctx.shadowBlur = 20;
  ctx.shadowColor = '#000000';
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = 1.5;

  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(hx, hy, hudWidth, hudHeight, 4);
  else ctx.rect(hx, hy, hudWidth, hudHeight);
  ctx.fill();
  ctx.stroke();

  // Flashing Biometric Signal Beacon
  const blinkLevel = Math.sin(time / 180) * 0.3 + 0.7;
  ctx.fillStyle = excludeFace ? '#ef4444' : accentColor;
  ctx.globalAlpha = blinkLevel;
  ctx.beginPath();
  ctx.arc(hx + 18, hy + hudHeight / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1.0;

  // Dynamic Console headers
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ffffff';
  ctx.letterSpacing = '1px';
  ctx.textAlign = 'left';
  const consoleHeader = excludeFace ? 'NEURAL_MASKING_ACTIVE' : 'FACIAL_MAPPING_CORE [v9.0]';
  ctx.fillText(consoleHeader, hx + 34, hy + 16);

  // Status analytics telemetry details
  ctx.font = '7px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  const trackerStatistics = excludeFace 
    ? `MODULE_THREAT: EXCLUDE_FACE | SHIELD_INTEGRITY: 100% | CRYPTO: SHA-512` 
    : `MAPPED_NODES: 468/468 | LATENCY: 8.2ms | STABILITY: 100.0%`;
  ctx.fillText(trackerStatistics, hx + 34, hy + 28);

  // Divider
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(hx + hudWidth * 0.58, hy + 8);
  ctx.lineTo(hx + hudWidth * 0.58, hy + hudHeight - 8);
  ctx.stroke();

  // Integrated dynamic wave visualizer representing facial muscle oscillations
  ctx.save();
  ctx.translate(hx + hudWidth * 0.62, hy + hudHeight / 2);
  ctx.strokeStyle = excludeFace ? '#f87171' : accentColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 35; i++) {
    const vx = i * 3.4;
    const vy = Math.sin((time / 100) + (i / 3)) * (4.5 + Math.random() * 2);
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // 9. HIGH-SPEED FLOATING DIAGNOSTIC RUNLOGS (LEFT DEVIATION)
  ctx.save();
  const indexX = cx - rSize * 1.8;
  const indexY = cy - rSize;
  ctx.font = '6px "JetBrains Mono", monospace';
  for (let i = 0; i < 6; i++) {
    const ratioLevel = 0.45 - (i * 0.07);
    ctx.fillStyle = `rgba(255, 255, 255, ${ratioLevel})`;
    const verticalShift = (time / 40) % 14;
    const itemY = indexY + i * 13 - verticalShift;
    if (itemY > indexY - 10) {
      const address = `0x${Math.floor(Math.sin(time/5000 + i) * 32767 + 32768).toString(16).toUpperCase()}`;
      ctx.fillText(`TOPOLOGY_NODE_LINK:${address} [ESTABLISHED]`, indexX, itemY);
    }
  }
  ctx.restore();

  // 10. REAL-TIME TARGETING SCAN MATRIX LASER SCANBAR
  ctx.save();
  const scanPositionFraction = (time % 3200) / 3200;
  const laserY = minY * h + (maxY - minY) * h * scanPositionFraction;
  
  ctx.strokeStyle = primaryColor + '40';
  ctx.lineWidth = 1.3;
  ctx.shadowBlur = 14;
  ctx.shadowColor = primaryColor;
  ctx.beginPath();
  ctx.moveTo(cx - faceW * 0.72, laserY);
  ctx.lineTo(cx + faceW * 0.72, laserY);
  ctx.stroke();

  ctx.restore();
}
