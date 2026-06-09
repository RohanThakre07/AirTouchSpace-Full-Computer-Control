import { SkeletonState, ReconstructedJoint } from './skeletonReconstruction';

export function drawSkeletonHUD(
  ctx: CanvasRenderingContext2D,
  skeleton: SkeletonState,
  w: number,
  h: number
) {
  const time = performance.now();
  const joints = skeleton.joints;

  // Connection definitions (bones) for the complete biomechanical skeleton structure
  const bones = [
    // Head & Face (Fused deeply with ultra-high-resolution faceMesh nodes)
    ['neck', 'nose'],
    ['neck', 'chin'],
    ['nose', 'forehead'],
    ['nose', 'chin'],
    ['nose', 'lip_upper'],
    ['lip_upper', 'lip_lower'],
    ['nose', 'eye_l'],
    ['nose', 'eye_r'],
    ['eye_l', 'brow_l'],
    ['eye_r', 'brow_r'],
    ['eye_l', 'ear_l'],
    ['eye_r', 'ear_r'],
    ['mouth_l', 'mouth_r'],
    ['ear_l', 'chin'],
    ['ear_r', 'chin'],
    ['chin', 'shoulder_l'],
    ['chin', 'shoulder_r'],

    // Shoulder & Neck girdle
    ['neck', 'shoulder_l'],
    ['neck', 'shoulder_r'],
    ['shoulder_l', 'shoulder_r'],

    // Torso central spine chain
    ['shoulder_l', 'chest'],
    ['shoulder_r', 'chest'],
    ['chest', 'spine'],
    ['spine', 'pelvis'],
    ['pelvis', 'hip_l'],
    ['pelvis', 'hip_r'],
    ['hip_l', 'hip_r'],

    // Left Upper Extremity (Arm + Hand)
    ['shoulder_l', 'elbow_l'],
    ['elbow_l', 'wrist_l'],
    ['wrist_l', 'pinky_l'],
    ['wrist_l', 'index_l'],
    ['wrist_l', 'thumb_l'],

    // Right Upper Extremity (Arm + Hand)
    ['shoulder_r', 'elbow_r'],
    ['elbow_r', 'wrist_r'],
    ['wrist_r', 'pinky_r'],
    ['wrist_r', 'index_r'],
    ['wrist_r', 'thumb_r'],

    // Left Lower Extremity (Leg + Foot)
    ['hip_l', 'knee_l'],
    ['knee_l', 'ankle_l'],
    ['ankle_l', 'heel_l'],
    ['ankle_l', 'foot_l'],
    ['heel_l', 'foot_l'],

    // Right Lower Extremity (Leg + Foot)
    ['hip_r', 'knee_r'],
    ['knee_r', 'ankle_r'],
    ['ankle_r', 'heel_r'],
    ['ankle_r', 'foot_r'],
    ['heel_r', 'foot_r'],
  ];

  ctx.save();

  // 1. DRAW BONES
  bones.forEach(([a, b]) => {
    const p1 = joints[a];
    const p2 = joints[b];

    if (p1 && p2 && p1.confidence > 0.05 && p2.confidence > 0.05) {
      const isPredicted = p1.isPredicted || p2.isPredicted;
      const isTracked = p1.isTemporallyTracked || p2.isTemporallyTracked;

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);

      // Cybernetic line style
      if (isTracked) {
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.4)'; // Orange (Tracking)
      } else if (isPredicted) {
        ctx.setLineDash([6, 3]);
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)'; // Yellow (Inferred)
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.6)'; // Cyan (Ground Truth)
      }

      ctx.lineWidth = 1.5;
      ctx.stroke();
      
      // Add small joint-connector dots at midpoints for cyber-aesthetic
      if (!isPredicted && !isTracked) {
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        ctx.fillStyle = 'rgba(34, 211, 238, 0.3)';
        ctx.beginPath(); ctx.arc(mx, my, 1.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  });

  // 2. DRAW JOINTS
  Object.entries(joints).forEach(([name, joint]) => {
    if (joint.confidence < 0.05) return;

    const pulse = (Math.sin(time / 150) + 1) / 2;
    const size = joint.isPredicted ? 3 : 5;

    // Color based on status
    let color = '#22d3ee'; // Cyan (Observed)
    if (joint.isTemporallyTracked) color = '#fb923c'; // Orange
    else if (joint.isPredicted) color = '#facc15'; // Yellow (Predicted)

    ctx.save();
    ctx.translate(joint.x, joint.y);

    // Glow for high confidence
    if (joint.confidence > 0.8) {
      ctx.shadowBlur = 12;
      ctx.shadowColor = color;
    }
    
    // Joint Core
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();

    // Secondary UI - Data Brackers
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    const brSize = size + 3 + pulse * 2;
    ctx.moveTo(-brSize, -brSize/2); ctx.lineTo(-brSize, -brSize); ctx.lineTo(-brSize/2, -brSize);
    ctx.moveTo(brSize/2, -brSize); ctx.lineTo(brSize, -brSize); ctx.lineTo(brSize, -brSize/2);
    ctx.moveTo(brSize, brSize/2); ctx.lineTo(brSize, brSize); ctx.lineTo(brSize/2, brSize);
    ctx.moveTo(-brSize/2, brSize); ctx.lineTo(-brSize, brSize); ctx.lineTo(-brSize, brSize/2);
    ctx.stroke();

    // Predicted / Tracked Status Labels
    if (joint.isPredicted || joint.isTemporallyTracked || name.includes('shoulder')) {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 7px "JetBrains Mono", monospace';
      ctx.fillText(name.toUpperCase(), 10, -10);
      
      ctx.font = '500 5px "JetBrains Mono", monospace';
      const statusText = joint.isTemporallyTracked ? 'TEMPORAL_ANCHOR' : (joint.isPredicted ? 'KINEMATIC_INFERENCE' : 'STABLE_LOCK');
      ctx.fillStyle = color;
      ctx.fillText(statusText, 10, -4);
      
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`CONF: ${(joint.confidence * 100).toFixed(1)}%`, 10, 2);
    }

    // MOTION VECTOR FORECASTING
    if (Math.hypot(joint.velocity.x, joint.velocity.y) > 0.02) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.3;
      ctx.setLineDash([2, 1]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(joint.velocity.x * 40, joint.velocity.y * 40);
      ctx.stroke();
      
      // Arrow head
      const vLen = Math.hypot(joint.velocity.x, joint.velocity.y) * 40;
      if (vLen > 5) {
        ctx.save();
        ctx.rotate(Math.atan2(joint.velocity.y, joint.velocity.x));
        ctx.beginPath();
        ctx.moveTo(vLen, 0); ctx.lineTo(vLen-3, -2); ctx.lineTo(vLen-3, 2); ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  });

  // 3. TELEMETRY SIDEBAR IN HUD
  drawHUDStats(ctx, skeleton, w, h);

  ctx.restore();
}

function drawHUDStats(ctx: CanvasRenderingContext2D, skeleton: SkeletonState, w: number, h: number) {
  const panelX = w - 220;
  const panelY = 40;
  
  ctx.save();
  ctx.translate(panelX, panelY);
  
  // Background Panel
  ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(0, 0, 200, 180);
  ctx.fill();
  ctx.stroke();

  // Header
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 10px "JetBrains Mono", monospace';
  ctx.fillText('SKELETAL_RECON_OS_V4.2', 10, 20);
  
  // Stats
  let predictedCount = 0;
  let trackedCount = 0;
  let observedCount = 0;
  
  Object.values(skeleton.joints).forEach(j => {
    if (j.isTemporallyTracked) trackedCount++;
    else if (j.isPredicted) predictedCount++;
    else observedCount++;
  });

  ctx.fillStyle = '#aaaaaa';
  ctx.font = '8px "JetBrains Mono", monospace';
  ctx.fillText(`OBSERVED_NODES: ${observedCount}`, 10, 45);
  ctx.fillText(`PREDICTED_NODES: ${predictedCount}`, 10, 60);
  ctx.fillText(`TEMPORAL_LOCKS: ${trackedCount}`, 10, 75);
  
  // Confidence Bar
  const avgConf = Object.values(skeleton.joints).reduce((acc, j) => acc + j.confidence, 0) / Object.keys(skeleton.joints).length;
  ctx.fillText('GLOBAL_CONFIDENCE_INDEX', 10, 100);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(10, 105, 180, 4);
  ctx.fillStyle = avgConf > 0.7 ? '#22d3ee' : '#eab308';
  ctx.fillRect(10, 105, 180 * avgConf, 4);

  // Status indicators
  const status = avgConf > 0.6 ? 'SYSTEM_STABLE' : 'INTEGRITY_WARNING';
  ctx.font = 'bold 9px "JetBrains Mono", monospace';
  ctx.fillStyle = avgConf > 0.6 ? '#22d3ee' : '#ef4444';
  ctx.fillText(status, 10, 130);

  // Animated scan line in panel
  const time = performance.now();
  const scanY = (time / 20) % 180;
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.1)';
  ctx.beginPath();
  ctx.moveTo(0, scanY); ctx.lineTo(200, scanY);
  ctx.stroke();

  ctx.restore();
}
