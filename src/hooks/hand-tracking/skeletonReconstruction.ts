import { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { ElbowTelemetryData } from './elbowTelemetry';
import { OneEuroFilter3D } from './oneEuroFilter';

export interface ReconstructedJoint {
  x: number;
  y: number;
  z: number;
  confidence: number;
  isPredicted: boolean;
  isTemporallyTracked: boolean;
  velocity: { x: number; y: number; z: number };
}

export interface SkeletonState {
  joints: Record<string, ReconstructedJoint>;
  timestamp: number;
}

// Anatomical Bone Length Ratios (relative to head height, shoulder width or torso length)
const ANATOMICAL_RATIOS = {
  UPPER_ARM: 0.35, // relative to torso length
  FOREARM: 0.30,
  THIGH: 0.45,
  SHIN: 0.40,
  SHOULDER_WIDTH: 0.38,
};

// Temporal filtering state with custom OneEuroFilters
const jointFilters: Record<string, OneEuroFilter3D> = {};

function getJointFilter(name: string): OneEuroFilter3D {
  if (!jointFilters[name]) {
    // Parameters optimized for ultra-low latency:
    // minCutoff = 1.0 (highly responsive at slow speeds)
    // beta = 0.08 (highly responsive to fast body motions, matching hands/face)
    // dCutoff = 1.0
    jointFilters[name] = new OneEuroFilter3D(1.0, 0.08, 1.0);
  }
  return jointFilters[name];
}

// Temporal state for tracking persistence & velocity decay
const temporalState: Record<string, {
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  lastConfidence: number;
  framesSinceObserved: number;
}> = {};

const MAX_TRACKING_FRAMES = 60; // Persistence lifetime in frames

/**
 * Circle-Circle intersection solver to predict ideal elbow coordinates
 * assuming a hinge joint constraint from high-precision shoulder & wrist anchors.
 */
function solveSegmentHingeIntersection(
  sh: { x: number; y: number; z: number },
  wr: { x: number; y: number; z: number },
  isRight: boolean,
  estimatedForearmLen: number,
  torsoLen: number
): { x: number; y: number; z: number } {
  const dx = wr.x - sh.x;
  const dy = wr.y - sh.y;
  const d = Math.hypot(dx, dy);

  // Define physiological lengths for upper arm (L1) and forearm (L2)
  const L1 = torsoLen * 0.45; // upper arm length physically proportional to chest-to-pelvis length
  const L2 = estimatedForearmLen > 35 ? estimatedForearmLen : torsoLen * 0.38;

  if (d < 0.01) {
    const defaultYOffset = L1 * 0.8;
    return { x: sh.x + (isRight ? 1 : -1) * L1 * 0.5, y: sh.y + defaultYOffset, z: sh.z };
  }

  // Handle over-elongation or extreme fold safely
  const minReach = Math.abs(L1 - L2) + 2;
  const maxReach = L1 + L2 - 2;
  const dClamp = Math.max(minReach, Math.min(maxReach, d));

  // Cosine rule on the shoulder joint to find the deviation of elbow from shoulder-to-wrist line
  const cosTheta = (L1 * L1 + dClamp * dClamp - L2 * L2) / (2 * L1 * dClamp);
  const theta = Math.acos(Math.max(-1.0, Math.min(1.0, cosTheta)));

  // Center vector angle from shoulder to wrist
  const baseAngle = Math.atan2(dy, dx);

  // Mirage selfie-view outward flexion bias
  const bendingFactor = isRight ? 1 : -1;
  const elbowAngle = baseAngle + theta * bendingFactor;

  return {
    x: sh.x + Math.cos(elbowAngle) * L1,
    y: sh.y + Math.sin(elbowAngle) * L1,
    z: (sh.z + wr.z) / 2
  };
}

/**
 * Biomechanical segment distance clamp. Projects child joint coordinates relative to parent coordinates
 * using physiological target lengths and a tolerance ratio to ensure a consistent skeleton layout
 * without erratic/impossible segment elongation.
 */
function projectAndClampSegment(
  parent: ReconstructedJoint | undefined,
  child: ReconstructedJoint | undefined,
  targetLen: number,
  tolerance = 0.25
) {
  if (!parent || !child) return;
  const dx = child.x - parent.x;
  const dy = child.y - parent.y;
  const dz = child.z - parent.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  
  if (dist < 1.0) return;
  
  const minLen = targetLen * (1.0 - tolerance);
  const maxLen = targetLen * (1.0 + tolerance);
  
  if (dist > maxLen) {
    const scale = maxLen / dist;
    child.x = parent.x + dx * scale;
    child.y = parent.y + dy * scale;
    child.z = parent.z + dz * scale;
    child.isPredicted = true;
  } else if (dist < minLen) {
    const scale = minLen / dist;
    child.x = parent.x + dx * scale;
    child.y = parent.y + dy * scale;
    child.z = parent.z + dz * scale;
    child.isPredicted = true;
  }
}

export function reconstructFullBodySkeleton(
  poseLandmarks: NormalizedLandmark[] | undefined,
  faceLandmarks: NormalizedLandmark[] | undefined,
  rightHandLandmarks: NormalizedLandmark[] | undefined,
  leftHandLandmarks: NormalizedLandmark[] | undefined,
  rightElbowTelemetry: ElbowTelemetryData | undefined,
  leftElbowTelemetry: ElbowTelemetryData | undefined,
  w: number,
  h: number,
  dt: number,
  isPoseFresh = true,
  isFaceFresh = true
): SkeletonState {
  const result: Record<string, ReconstructedJoint> = {};
  const now = performance.now();

  // Full coverage MediaPipe indexes mapping to explicit semantic bones
  const jointMap: Record<string, { source: 'pose' | 'face', idx: number }> = {
    'nose': { source: 'pose', idx: 0 },
    'eye_l': { source: 'pose', idx: 2 },
    'eye_r': { source: 'pose', idx: 5 },
    'ear_l': { source: 'pose', idx: 7 },
    'ear_r': { source: 'pose', idx: 8 },
    'mouth_l': { source: 'pose', idx: 9 },
    'mouth_r': { source: 'pose', idx: 10 },
    'forehead': { source: 'face', idx: 10 },
    'chin': { source: 'face', idx: 152 },
    'lip_upper': { source: 'face', idx: 13 },
    'lip_lower': { source: 'face', idx: 14 },
    'brow_l': { source: 'face', idx: 70 },
    'brow_r': { source: 'face', idx: 300 },
    'shoulder_l': { source: 'pose', idx: 11 },
    'shoulder_r': { source: 'pose', idx: 12 },
    'elbow_l': { source: 'pose', idx: 13 },
    'elbow_r': { source: 'pose', idx: 14 },
    'wrist_l': { source: 'pose', idx: 15 },
    'wrist_r': { source: 'pose', idx: 16 },
    'pinky_l': { source: 'pose', idx: 17 },
    'pinky_r': { source: 'pose', idx: 18 },
    'index_l': { source: 'pose', idx: 19 },
    'index_r': { source: 'pose', idx: 20 },
    'thumb_l': { source: 'pose', idx: 21 },
    'thumb_r': { source: 'pose', idx: 22 },
    'hip_l': { source: 'pose', idx: 23 },
    'hip_r': { source: 'pose', idx: 24 },
    'knee_l': { source: 'pose', idx: 25 },
    'knee_r': { source: 'pose', idx: 26 },
    'ankle_l': { source: 'pose', idx: 27 },
    'ankle_r': { source: 'pose', idx: 28 },
    'heel_l': { source: 'pose', idx: 29 },
    'heel_r': { source: 'pose', idx: 30 },
    'foot_l': { source: 'pose', idx: 31 },
    'foot_r': { source: 'pose', idx: 32 },
  };

  // 1. RAW EXTRACTION, ALIGNMENT & PRE-SMOOTHING
  Object.entries(jointMap).forEach(([name, def]) => {
    let raw: NormalizedLandmark | undefined;
    let defFresh = true;
    if (def.source === 'pose' && poseLandmarks) {
      raw = poseLandmarks[def.idx];
      defFresh = isPoseFresh;
    } else if (def.source === 'face' && faceLandmarks) {
      raw = faceLandmarks[def.idx];
      defFresh = isFaceFresh;
    }
    
    // Override / fuse high-precision faceMesh nodes directly when available for seamless connection
    let faceMeshUsed = false;
    if (faceLandmarks && faceLandmarks.length > 0) {
      if (name === 'nose' && faceLandmarks[1]) { raw = faceLandmarks[1]; faceMeshUsed = true; }
      else if (name === 'eye_l' && faceLandmarks[133]) { raw = faceLandmarks[133]; faceMeshUsed = true; }
      else if (name === 'eye_r' && faceLandmarks[362]) { raw = faceLandmarks[362]; faceMeshUsed = true; }
      else if (name === 'ear_l' && faceLandmarks[234]) { raw = faceLandmarks[234]; faceMeshUsed = true; }
      else if (name === 'ear_r' && faceLandmarks[454]) { raw = faceLandmarks[454]; faceMeshUsed = true; }
      else if (name === 'mouth_l' && faceLandmarks[61]) { raw = faceLandmarks[61]; faceMeshUsed = true; }
      else if (name === 'mouth_r' && faceLandmarks[291]) { raw = faceLandmarks[291]; faceMeshUsed = true; }
    }

    const isObserved = raw && (faceMeshUsed ? isFaceFresh : defFresh) && (raw.visibility ?? 1.0) > 0.20;
    
    // Initialize filter for newly seen joints
    if (!temporalState[name]) {
      const initialX = raw ? (1.0 - raw.x) : 0.5;
      temporalState[name] = {
        pos: { x: initialX, y: raw?.y || 0.5, z: raw?.z || 0 },
        vel: { x: 0, y: 0, z: 0 },
        lastConfidence: 0,
        framesSinceObserved: 1000
      };
    }

    const state = temporalState[name];
    
    if (isObserved) {
      // MIRROR PREVENTER: Map normalized values with selfie mirroring
      const targetX = 1.0 - raw!.x;
      const targetY = raw!.y;
      const targetZ = raw!.z ?? 0;

      // Filter raw input with One Euro Filter to remove noise & jitter immediately
      const filter = getJointFilter(name);
      
      // If we was lost for quite a while, reset filter to avoid snapping latency
      if (state.framesSinceObserved > 12) {
        filter.reset();
      }

      const filtered = filter.filter(targetX, targetY, targetZ, now);
      
      // Calculate joint motion velocity vector
      const vx = (filtered.x - state.pos.x) / dt;
      const vy = (filtered.y - state.pos.y) / dt;
      const vz = (filtered.z - state.pos.z) / dt;

      state.pos.x = filtered.x;
      state.pos.y = filtered.y;
      state.pos.z = filtered.z;

      state.vel.x = state.vel.x * 0.4 + vx * 0.6;
      state.vel.y = state.vel.y * 0.4 + vy * 0.6;
      state.vel.z = state.vel.z * 0.4 + vz * 0.6;

      state.lastConfidence = raw!.visibility ?? 1.0;
      state.framesSinceObserved = 0;
    } else {
      // Physics extrapolation / inertia glide on joint loss
      state.pos.x += state.vel.x * dt;
      state.pos.y += state.vel.y * dt;
      state.pos.z += state.vel.z * dt;
      
      // Frictional deceleration
      state.vel.x *= 0.8;
      state.vel.y *= 0.8;
      state.vel.z *= 0.8;
      
      state.framesSinceObserved++;
    }

    const confidence = isObserved 
      ? state.lastConfidence 
      : Math.max(0, state.lastConfidence * (1.0 - state.framesSinceObserved / MAX_TRACKING_FRAMES));

    if (confidence > 0.01) {
      result[name] = {
        x: state.pos.x * w,
        y: state.pos.y * h,
        z: state.pos.z * w,
        confidence: confidence,
        isPredicted: !isObserved,
        isTemporallyTracked: !isObserved && state.framesSinceObserved < MAX_TRACKING_FRAMES,
        velocity: { ...state.vel }
      };
    }
  });

  // 2. FACE CORE INFRASTRUCTURE
  if (!result['nose']) {
    if (result['eye_l'] && result['eye_r']) {
      result['nose'] = {
        x: (result['eye_l'].x + result['eye_r'].x) / 2,
        y: (result['eye_l'].y + result['eye_r'].y) / 2 + 10,
        z: (result['eye_l'].z + result['eye_r'].z) / 2,
        confidence: 0.5,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
    }
  }

  // 3. ANATOMICAL TORSO & PELVIS DETERMINATION
  // Determine standard head height
  const nose = result['nose'];
  const faceHeight = faceLandmarks && faceLandmarks.length > 152 
    ? Math.abs(faceLandmarks[152].y - faceLandmarks[10].y) * h 
    : h * 0.12;

  const chin = result['chin'];
  const forehead = result['forehead'];

  // Deriving the NECK node (critical core bridge deeply integrated with face tracking)
  if (chin && forehead) {
    const headLen = Math.abs(chin.y - forehead.y);
    result['neck'] = {
      x: chin.x,
      y: chin.y + headLen * 0.18, // Placed exactly below the lower chin based on face height proportions
      z: chin.z,
      confidence: chin.confidence * 0.96,
      isPredicted: false,
      isTemporallyTracked: false,
      velocity: { ...chin.velocity }
    };
  } else if (nose) {
    result['neck'] = {
      x: nose.x,
      y: nose.y + faceHeight * 0.95,
      z: nose.z,
      confidence: nose.confidence * 0.92,
      isPredicted: true,
      isTemporallyTracked: false,
      velocity: { x: 0, y: 0, z: 0 }
    };
  } else if (result['shoulder_l'] && result['shoulder_r']) {
    result['neck'] = {
      x: (result['shoulder_l'].x + result['shoulder_r'].x) / 2,
      y: (result['shoulder_l'].y + result['shoulder_r'].y) / 2 - 12,
      z: (result['shoulder_l'].z + result['shoulder_r'].z) / 2,
      confidence: 0.8,
      isPredicted: true,
      isTemporallyTracked: false,
      velocity: { x: 0, y: 0, z: 0 }
    };
  }

  const neck = result['neck'];

  // Deriving SHOULDER positions via rigid symmetry fallback if occluded
  ['l', 'r'].forEach(side => {
    const sName = `shoulder_${side}`;
    if (!result[sName] && neck) {
      const widthOffset = faceHeight * 1.5 * (side === 'l' ? -1 : 1);
      result[sName] = {
        x: neck.x + widthOffset,
        y: neck.y + 15,
        z: neck.z,
        confidence: 0.55,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
    }
  });

  // Calculate clean, level Chest Node
  if (result['shoulder_l'] && result['shoulder_r']) {
    result['chest'] = {
      x: (result['shoulder_l'].x + result['shoulder_r'].x) / 2,
      y: (result['shoulder_l'].y + result['shoulder_r'].y) / 2 + faceHeight * 0.5,
      z: (result['shoulder_l'].z + result['shoulder_r'].z) / 2,
      confidence: Math.min(result['shoulder_l'].confidence, result['shoulder_r'].confidence) * 0.95,
      isPredicted: true,
      isTemporallyTracked: false,
      velocity: { x: 0, y: 0, z: 0 }
    };
  }

  // derive HIPS or place fallbacks
  if (result['shoulder_l'] && result['shoulder_r'] && (!result['hip_l'] || !result['hip_r'])) {
    const estimatedTorsoLength = faceHeight * 3.5;
    ['l', 'r'].forEach(side => {
      const hName = `hip_${side}`;
      const sName = `shoulder_${side}`;
      if (!result[hName] && result[sName]) {
        result[hName] = {
          x: result[sName].x * 0.9 + (neck ? neck.x * 0.1 : result[sName].x * 0.1),
          y: result[sName].y + estimatedTorsoLength,
          z: result[sName].z,
          confidence: 0.5,
          isPredicted: true,
          isTemporallyTracked: false,
          velocity: { x: 0, y: 0, z: 0 }
        };
      }
    });
  }

  // Derive Pelvis from Hip Midpoint
  if (result['hip_l'] && result['hip_r']) {
    result['pelvis'] = {
      x: (result['hip_l'].x + result['hip_r'].x) / 2,
      y: (result['hip_l'].y + result['hip_r'].y) / 2,
      z: (result['hip_l'].z + result['hip_r'].z) / 2,
      confidence: Math.min(result['hip_l'].confidence, result['hip_r'].confidence) * 0.9,
      isPredicted: true,
      isTemporallyTracked: false,
      velocity: { x: 0, y: 0, z: 0 }
    };
  }

  // Create robust biomechanical torso scale
  const torsoLen = (result['chest'] && result['pelvis']) 
    ? Math.max(80, Math.hypot(result['chest'].x - result['pelvis'].x, result['chest'].y - result['pelvis'].y))
    : faceHeight * 3.0;

  // Deriving the central spine
  if (result['chest'] && result['pelvis']) {
    result['spine'] = {
      x: (result['chest'].x + result['pelvis'].x) / 2,
      y: (result['chest'].y + result['pelvis'].y) / 2,
      z: (result['chest'].z + result['pelvis'].z) / 2,
      confidence: Math.min(result['chest'].confidence, result['pelvis'].confidence) * 0.92,
      isPredicted: true,
      isTemporallyTracked: false,
      velocity: { x: 0, y: 0, z: 0 }
    };
  }

  // 4. BILATERAL STABILITY ENGINE (SHOULDERS & HIPS RECTIFICATION)
  // Reflect high-reliability values across the spine anchor in case of sudden occlusions
  if (result['neck']) {
    const midline = result['neck'];
    // Symmetry check for shoulders
    const lSh = result['shoulder_l'];
    const rSh = result['shoulder_r'];
    if (lSh && lSh.confidence > 0.78 && (!rSh || rSh.confidence < 0.45)) {
      const rx = midline.x + (midline.x - lSh.x);
      result['shoulder_r'] = {
        x: rx,
        y: lSh.y,
        z: lSh.z,
        confidence: lSh.confidence * 0.75,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: -lSh.velocity.x, y: lSh.velocity.y, z: -lSh.velocity.z }
      };
    } else if (rSh && rSh.confidence > 0.78 && (!lSh || lSh.confidence < 0.45)) {
      const lx = midline.x - (rSh.x - midline.x);
      result['shoulder_l'] = {
        x: lx,
        y: rSh.y,
        z: rSh.z,
        confidence: rSh.confidence * 0.75,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: -rSh.velocity.x, y: rSh.velocity.y, z: -rSh.velocity.z }
      };
    }
  }

  if (result['pelvis']) {
    const midline = result['pelvis'];
    // Symmetry check for hips
    const lHp = result['hip_l'];
    const rHp = result['hip_r'];
    if (lHp && lHp.confidence > 0.75 && (!rHp || rHp.confidence < 0.42)) {
      result['hip_r'] = {
        x: midline.x + (midline.x - lHp.x),
        y: lHp.y,
        z: lHp.z,
        confidence: lHp.confidence * 0.72,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: -lHp.velocity.x, y: lHp.velocity.y, z: -lHp.velocity.z }
      };
    } else if (rHp && rHp.confidence > 0.75 && (!lHp || lHp.confidence < 0.42)) {
      result['hip_l'] = {
        x: midline.x - (rHp.x - midline.x),
        y: rHp.y,
        z: rHp.z,
        confidence: rHp.confidence * 0.72,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: -rHp.velocity.x, y: rHp.velocity.y, z: -rHp.velocity.z }
      };
    }
  }

  // 5. HIGH-RESOLUTION HAND LANDMARK FUSION (OVERLAYS WRISTS & FINGER GRIDS)
  ['l', 'r'].forEach(side => {
    const wName = `wrist_${side}`;
    const pName = `pinky_${side}`;
    const iName = `index_${side}`;
    const tName = `thumb_${side}`;
    
    const handLands = side === 'r' ? rightHandLandmarks : leftHandLandmarks;
    
    if (handLands && handLands.length > 20) {
      // Sub-millimeter HandLandmarker detected. Override Pose dots!
      result[wName] = {
        x: (1.0 - handLands[0].x) * w,
        y: handLands[0].y * h,
        z: handLands[0].z * w,
        confidence: 0.98,
        isPredicted: false,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
      
      // thumb tip (landmark 4)
      result[tName] = {
        x: (1.0 - handLands[4].x) * w,
        y: handLands[4].y * h,
        z: handLands[4].z * w,
        confidence: 0.97,
        isPredicted: false,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
      
      // index tip (landmark 8)
      result[iName] = {
        x: (1.0 - handLands[8].x) * w,
        y: handLands[8].y * h,
        z: handLands[8].z * w,
        confidence: 0.97,
        isPredicted: false,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };

      // pinky tip (landmark 20)
      result[pName] = {
        x: (1.0 - handLands[20].x) * w,
        y: handLands[20].y * h,
        z: handLands[20].z * w,
        confidence: 0.97,
        isPredicted: false,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
    }
  });

  // 6. DEEP ELBOW RESOLVE (TRI-SENSOR FUSION)
  // Blends: Camera Pose coordinate, skin outline contour, and physiological Hinge-joint physics
  ['l', 'r'].forEach(side => {
    const sName = `shoulder_${side}`;
    const eName = `elbow_${side}`;
    const wName = `wrist_${side}`;
    const isRight = side === 'r';
    
    const elbowTelemetry = isRight ? rightElbowTelemetry : leftElbowTelemetry;
    
    const wr = result[wName];
    const sh = result[sName];

    if (wr && sh) {
      // 1. Compute Biomechanical hinge candidate
      const biomechanicalCandidate = solveSegmentHingeIntersection(
        sh,
        wr,
        isRight,
        elbowTelemetry?.forearmLength ?? 0,
        torsoLen
      );

      // Raw tracking observation of elbow (if any)
      const rawPoseElbow = temporalState[eName];
      const hasPoseObservation = rawPoseElbow && rawPoseElbow.framesSinceObserved === 0;

      // Establish weights for Tri-Sensor Fusion
      let sumWeight = 0;
      let targetX = 0;
      let targetY = 0;
      let targetZ = 0;

      // Sensor A: Raw Camera Pose detection
      if (hasPoseObservation) {
        const poseW = Math.max(0.2, rawPoseElbow.lastConfidence * 0.7);
        targetX += rawPoseElbow.pos.x * w * poseW;
        targetY += rawPoseElbow.pos.y * h * poseW;
        targetZ += rawPoseElbow.pos.z * w * poseW;
        sumWeight += poseW;
      }

      // Sensor B: Skin Contour / Optical Silhouette scanning
      if (elbowTelemetry && elbowTelemetry.confidence > 0.4) {
        const telemetryW = elbowTelemetry.confidence * 1.3; // Contour scans are highly reliable!
        targetX += elbowTelemetry.elbowX * telemetryW;
        targetY += elbowTelemetry.elbowY * telemetryW;
        targetZ += sh.z * telemetryW;
        sumWeight += telemetryW;
      }

      // Sensor C: Biomechanical Hinge geometry constraints
      const bioW = 0.45; // Constant restorative bone constraint
      targetX += biomechanicalCandidate.x * bioW;
      targetY += biomechanicalCandidate.y * bioW;
      targetZ += biomechanicalCandidate.z * bioW;
      sumWeight += bioW;

      // Perform weighted averaging
      const fusedX = targetX / sumWeight;
      const fusedY = targetY / sumWeight;
      const fusedZ = targetZ / sumWeight;

      // Filter the fused joint coordinate with One Euro Filter
      const filter = getJointFilter(eName);
      if (!rawPoseElbow || rawPoseElbow.framesSinceObserved > 12) {
        filter.reset();
      }
      const finalFused = filter.filter(fusedX / w, fusedY / h, fusedZ / w, now);

      result[eName] = {
        x: finalFused.x * w,
        y: finalFused.y * h,
        z: finalFused.z * w,
        confidence: Math.min(1.0, sumWeight * 0.8),
        isPredicted: !hasPoseObservation && (!elbowTelemetry || !elbowTelemetry.isLockActive),
        isTemporallyTracked: hasPoseObservation || (elbowTelemetry ? elbowTelemetry.isLockActive : false),
        velocity: { x: 0, y: 0, z: 0 }
      };
    }
  });

  // 7. LEGS & LOWER BODY CONTINUITY
  ['l', 'r'].forEach(side => {
    const hName = `hip_${side}`;
    const kName = `knee_${side}`;
    const aName = `ankle_${side}`;
    const hlName = `heel_${side}`;
    const fName = `foot_${side}`;

    const hip = result[hName];
    const knee = result[kName];
    const ankle = result[aName];

    // Predict knee if ankle and hip exist
    if (hip && ankle && !knee) {
      result[kName] = {
        x: (hip.x + ankle.x) / 2 + (side === 'l' ? -15 : 15),
        y: (hip.y + ankle.y) / 2,
        z: (hip.z + ankle.z) / 2,
        confidence: Math.min(hip.confidence, ankle.confidence) * 0.72,
        isPredicted: true,
        isTemporallyTracked: false,
        velocity: { x: 0, y: 0, z: 0 }
      };
    }

    // Foot index / Heel connections
    if (ankle) {
      if (!result[hlName]) {
        result[hlName] = {
          x: ankle.x + (side === 'l' ? 12 : -12),
          y: ankle.y + 15,
          z: ankle.z,
          confidence: ankle.confidence * 0.85,
          isPredicted: true,
          isTemporallyTracked: false,
          velocity: { x: 0, y: 0, z: 0 }
        };
      }
      if (!result[fName]) {
        result[fName] = {
          x: ankle.x + (side === 'l' ? -25 : 25),
          y: ankle.y + 20,
          z: ankle.z,
          confidence: ankle.confidence * 0.82,
          isPredicted: true,
          isTemporallyTracked: false,
          velocity: { x: 0, y: 0, z: 0 }
        };
      }
    }
  });

  // 8. BIOMECHANICAL STRUCTURAL REFINEMENT PASS (Inverse Kinematic Posture Constraints)
  // Ensures that physical segment links retain realistic, stable lengths based on the torso scale
  const estUpperArm = torsoLen * 0.42;
  const estForearm = torsoLen * 0.38;
  const estThigh = torsoLen * 0.52;
  const estShin = torsoLen * 0.48;

  ['l', 'r'].forEach(side => {
    // Upper limbs (Shoulder -> Elbow -> Wrist)
    projectAndClampSegment(result[`shoulder_${side}`], result[`elbow_${side}`], estUpperArm, 0.25);
    projectAndClampSegment(result[`elbow_${side}`], result[`wrist_${side}`], estForearm, 0.25);
    
    // Lower limbs (Hip -> Knee -> Ankle)
    projectAndClampSegment(result[`hip_${side}`], result[`knee_${side}`], estThigh, 0.25);
    projectAndClampSegment(result[`knee_${side}`], result[`ankle_${side}`], estShin, 0.25);
  });

  return { joints: result, timestamp: now };
}
