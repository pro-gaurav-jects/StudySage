export interface StudentPoseState {
  stageIndex: 0 | 1 | 2 | 3;
  // Root character transform
  hipY: number;
  hipZ: number;
  torsoPitch: number;
  torsoYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  // Expressions
  browFurrow: number; // +1 furrowed confusion, -0.5 lifted happy
  smileAmount: number; // -0.5 confused wobble, +1 bright smile
  // Articulated limbs (radians)
  leftShoulderX: number;
  leftShoulderZ: number;
  leftElbowX: number;
  rightShoulderX: number;
  rightShoulderZ: number;
  rightElbowX: number;
  rightWristZ: number;
  thumbUpFactor: number; // 0 -> neutral hand, 1 -> bold thumbs-up
  leftHipX: number;
  leftKneeX: number;
  rightHipX: number;
  rightKneeX: number;
  // Scene props visibility & transforms
  questionOpacity: number;
  questionScale: number;
  chairOpacity: number;
  chairX: number;
  chairZ: number;
  notesOpacity: number;
  notesInHands: number; // 1 = held up in hands, 0 = resting on desk
  deskOpacity: number;
  deskZ: number;
  laptopOpenAngle: number; // 0 = closed, 1 = open glowing StudySage search screen
  celebrationFactor: number; // 0..1 happy sparkles & check accent
}

interface KeyframeEntry {
  t: number;
  pose: StudentPoseState;
}

const KEYFRAMES: KeyframeEntry[] = [
  // Stage 1 (t = 0.00): Standing facing you, head tilted, scratching head, ? hovering above
  {
    t: 0.0,
    pose: {
      stageIndex: 0,
      hipY: 0,
      hipZ: 0.25,
      torsoPitch: 0.04,
      torsoYaw: 0.0,
      headPitch: 0.06,
      headYaw: 0.04,
      headRoll: 0.16,
      browFurrow: 1.0,
      smileAmount: -0.35,
      leftShoulderX: 0.12,
      leftShoulderZ: 0.18,
      leftElbowX: -0.25,
      rightShoulderX: -2.15,
      rightShoulderZ: -0.45,
      rightElbowX: -1.45,
      rightWristZ: 0.2,
      thumbUpFactor: 0,
      leftHipX: 0,
      leftKneeX: 0,
      rightHipX: 0,
      rightKneeX: 0,
      questionOpacity: 1,
      questionScale: 1,
      chairOpacity: 0,
      chairX: -1.9,
      chairZ: -0.55,
      notesOpacity: 0,
      notesInHands: 1,
      deskOpacity: 0,
      deskZ: 1.85,
      laptopOpenAngle: 0,
      celebrationFactor: 0,
    },
  },
  // Stage 2 (t = 0.34): Sitting on chair holding PDFs & notes, still confused looking between pages and viewer
  {
    t: 0.34,
    pose: {
      stageIndex: 1,
      hipY: -0.42,
      hipZ: -0.08,
      torsoPitch: 0.14,
      torsoYaw: -0.14,
      headPitch: 0.16,
      headYaw: 0.12,
      headRoll: -0.14,
      browFurrow: 0.9,
      smileAmount: -0.3,
      leftShoulderX: -0.95,
      leftShoulderZ: -0.18,
      leftElbowX: -0.9,
      rightShoulderX: -0.98,
      rightShoulderZ: 0.18,
      rightElbowX: -0.88,
      rightWristZ: 0,
      thumbUpFactor: 0,
      leftHipX: -1.42,
      leftKneeX: 1.42,
      rightHipX: -1.42,
      rightKneeX: 1.42,
      questionOpacity: 0.78,
      questionScale: 0.76,
      chairOpacity: 1,
      chairX: 0,
      chairZ: -0.12,
      notesOpacity: 1,
      notesInHands: 1,
      deskOpacity: 0,
      deskZ: 1.85,
      laptopOpenAngle: 0,
      celebrationFactor: 0,
    },
  },
  // Stage 3 (t = 0.68): Sitting at desk in front of laptop, searching StudySage website
  {
    t: 0.68,
    pose: {
      stageIndex: 2,
      hipY: -0.42,
      hipZ: -0.12,
      torsoPitch: 0.22,
      torsoYaw: -0.32,
      headPitch: 0.22,
      headYaw: -0.1,
      headRoll: 0.02,
      browFurrow: 0.15,
      smileAmount: 0.25,
      leftShoulderX: -1.05,
      leftShoulderZ: -0.1,
      leftElbowX: -0.68,
      rightShoulderX: -1.05,
      rightShoulderZ: 0.1,
      rightElbowX: -0.68,
      rightWristZ: 0,
      thumbUpFactor: 0,
      leftHipX: -1.42,
      leftKneeX: 1.42,
      rightHipX: -1.42,
      rightKneeX: 1.42,
      questionOpacity: 0,
      questionScale: 0.2,
      chairOpacity: 1,
      chairX: 0,
      chairZ: -0.15,
      notesOpacity: 0.9,
      notesInHands: 0,
      deskOpacity: 1,
      deskZ: 0.92,
      laptopOpenAngle: 1,
      celebrationFactor: 0.15,
    },
  },
  // Stage 4 (t = 1.00): Leaning upright beside laptop, happy smile + bold thumbs-up toward viewer
  {
    t: 1.0,
    pose: {
      stageIndex: 3,
      hipY: -0.42,
      hipZ: -0.12,
      torsoPitch: -0.02,
      torsoYaw: 0.08,
      headPitch: -0.04,
      headYaw: 0.04,
      headRoll: 0.03,
      browFurrow: -0.45,
      smileAmount: 1.0,
      leftShoulderX: -0.35,
      leftShoulderZ: 0.22,
      leftElbowX: -0.45,
      rightShoulderX: -1.18,
      rightShoulderZ: -0.38,
      rightElbowX: -0.82,
      rightWristZ: -0.18,
      thumbUpFactor: 1,
      leftHipX: -1.42,
      leftKneeX: 1.42,
      rightHipX: -1.42,
      rightKneeX: 1.42,
      questionOpacity: 0,
      questionScale: 0,
      chairOpacity: 1,
      chairX: 0,
      chairZ: -0.15,
      notesOpacity: 0.85,
      notesInHands: 0,
      deskOpacity: 1,
      deskZ: 0.92,
      laptopOpenAngle: 1,
      celebrationFactor: 1,
    },
  },
];

function smoothstep01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clampScrollProgress(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

/**
 * Evaluates a continuous, strictly reversible 3D student pose along scroll progress [0..1].
 * Increasing scroll plays Stage 1 -> 2 -> 3 -> 4; decreasing scroll reverses cleanly back to Stage 1.
 */
export function sampleStudentStoryPose(rawProgress: number): StudentPoseState {
  const p = clampScrollProgress(rawProgress);

  let from = KEYFRAMES[0];
  let to = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (p >= KEYFRAMES[i].t && p <= KEYFRAMES[i + 1].t) {
      from = KEYFRAMES[i];
      to = KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, to.t - from.t);
  const alpha = smoothstep01((p - from.t) / span);

  const stageIndex: 0 | 1 | 2 | 3 =
    p < 0.2 ? 0 : p < 0.52 ? 1 : p < 0.84 ? 2 : 3;

  return {
    stageIndex,
    hipY: lerp(from.pose.hipY, to.pose.hipY, alpha),
    hipZ: lerp(from.pose.hipZ, to.pose.hipZ, alpha),
    torsoPitch: lerp(from.pose.torsoPitch, to.pose.torsoPitch, alpha),
    torsoYaw: lerp(from.pose.torsoYaw, to.pose.torsoYaw, alpha),
    headPitch: lerp(from.pose.headPitch, to.pose.headPitch, alpha),
    headYaw: lerp(from.pose.headYaw, to.pose.headYaw, alpha),
    headRoll: lerp(from.pose.headRoll, to.pose.headRoll, alpha),
    browFurrow: lerp(from.pose.browFurrow, to.pose.browFurrow, alpha),
    smileAmount: lerp(from.pose.smileAmount, to.pose.smileAmount, alpha),
    leftShoulderX: lerp(from.pose.leftShoulderX, to.pose.leftShoulderX, alpha),
    leftShoulderZ: lerp(from.pose.leftShoulderZ, to.pose.leftShoulderZ, alpha),
    leftElbowX: lerp(from.pose.leftElbowX, to.pose.leftElbowX, alpha),
    rightShoulderX: lerp(from.pose.rightShoulderX, to.pose.rightShoulderX, alpha),
    rightShoulderZ: lerp(from.pose.rightShoulderZ, to.pose.rightShoulderZ, alpha),
    rightElbowX: lerp(from.pose.rightElbowX, to.pose.rightElbowX, alpha),
    rightWristZ: lerp(from.pose.rightWristZ, to.pose.rightWristZ, alpha),
    thumbUpFactor: lerp(from.pose.thumbUpFactor, to.pose.thumbUpFactor, alpha),
    leftHipX: lerp(from.pose.leftHipX, to.pose.leftHipX, alpha),
    leftKneeX: lerp(from.pose.leftKneeX, to.pose.leftKneeX, alpha),
    rightHipX: lerp(from.pose.rightHipX, to.pose.rightHipX, alpha),
    rightKneeX: lerp(from.pose.rightKneeX, to.pose.rightKneeX, alpha),
    questionOpacity: lerp(from.pose.questionOpacity, to.pose.questionOpacity, alpha),
    questionScale: lerp(from.pose.questionScale, to.pose.questionScale, alpha),
    chairOpacity: lerp(from.pose.chairOpacity, to.pose.chairOpacity, alpha),
    chairX: lerp(from.pose.chairX, to.pose.chairX, alpha),
    chairZ: lerp(from.pose.chairZ, to.pose.chairZ, alpha),
    notesOpacity: lerp(from.pose.notesOpacity, to.pose.notesOpacity, alpha),
    notesInHands: lerp(from.pose.notesInHands, to.pose.notesInHands, alpha),
    deskOpacity: lerp(from.pose.deskOpacity, to.pose.deskOpacity, alpha),
    deskZ: lerp(from.pose.deskZ, to.pose.deskZ, alpha),
    laptopOpenAngle: lerp(from.pose.laptopOpenAngle, to.pose.laptopOpenAngle, alpha),
    celebrationFactor: lerp(from.pose.celebrationFactor, to.pose.celebrationFactor, alpha),
  };
}
