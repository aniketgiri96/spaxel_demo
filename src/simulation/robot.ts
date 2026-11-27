import type { Vec3 } from '../spatial/types';
import { box, capsule, sphere } from '../geometry/primitives';
import { minPartDistance } from '../geometry/distance';
import type { Part, Shape } from '../geometry/primitives';
import { clamp, makeFrame, normalize, sub, v3 } from '../geometry/vec';

/**
 * Procedural humanoid (≈1735 mm) at x≈+455 facing −X. Its left forearm (+Z side) is held
 * horizontally across the body at x = 270 mm — the interaction target.
 */

export interface RobotPoseInput {
  /** Point the head visor tracks (clamped yaw/pitch); purely a function of the current frame. */
  readonly lookAt: Vec3;
  /** World X of the robot's root (default: its standing position). The robot faces −X. */
  readonly rootX?: number;
  /** Gait phase in radians; one full step cycle is 2π. */
  readonly gaitPhase?: number;
  /** Leg swing amplitude in radians (0 = standing). */
  readonly legAmp?: number;
  /** Swing amplitude of the hanging right arm in radians. */
  readonly armAmp?: number;
  /** Left-arm reach: where the tip of its pointing digit should be, which way it approaches, and how far raised (0 = hanging, 1 = fully reaching). */
  readonly reach?: RobotReach;
}

export interface RobotReach {
  /** Centre of the rounded end of the pointing digit. */
  readonly tip: Vec3;
  /** Unit direction from the target back toward the robot; the digit lies along it. */
  readonly dir: Vec3;
  readonly blend: number;
}

/** Root X at which the robot was modelled; all part coordinates below are for this position. */
export const ROBOT_HOME_X = 452;

const SHOULDER_L: Vec3 = v3(456, 1410, 252);
const UPPER_ARM_MM = 296;
const FOREARM_MM = 250;
const PALM_MM = 84;
/** Length and radius of the robot's pointing digit. */
export const DIGIT_MM = 55;
export const DIGIT_RADIUS_MM = 8.5;
/** Part id of the digit the robot reaches with. */
export const ROBOT_DIGIT_ID = 'robot.hand.l.f0';
export const ROBOT_HEAD_CENTER: Vec3 = v3(452, 1632, 0);
const AXES_I = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)] as const;

function mk(id: string, name: string, link: string, shape: Shape): Part {
  return { id, name, entityId: 'robot', group: `robot:${link}`, shape };
}

const STATIC_ROBOT: readonly Part[] = (() => {
  const p: Part[] = [];
  for (const [side, z, label] of [['r', -110, 'Right'], ['l', 110, 'Left']] as const) {
    p.push(mk(`robot.foot.${side}`, `${label} foot`, `foot-${side}`, box(v3(430, 36, z), v3(130, 36, 62), AXES_I, 16)));
    p.push(mk(`robot.shin.${side}`, `${label} shank`, `shank-${side}`, capsule(v3(455, 92, z), v3(452, 500, z), 56)));
    p.push(mk(`robot.knee.${side}`, `${label} knee actuator`, `knee-${side}`, sphere(v3(452, 500, z), 64)));
    p.push(mk(`robot.thigh.${side}`, `${label} thigh`, `thigh-${side}`, capsule(v3(452, 500, z), v3(452, 905, z * 0.95), 72)));
  }
  p.push(mk('robot.pelvis', 'Pelvis', 'pelvis', box(v3(452, 960, 0), v3(104, 82, 168), AXES_I, 30)));
  p.push(mk('robot.waist', 'Waist actuator', 'waist', capsule(v3(452, 1035, 0), v3(452, 1120, 0), 92)));
  p.push(mk('robot.torso', 'Torso', 'torso', box(v3(456, 1285, 0), v3(120, 172, 196), AXES_I, 42)));
  // Flat upper-chest plate: the person's hand is held level with the top of their shoulder, above the torso's
  // rounded top edge, and the plate gives the fingertip a flat face to meet there (so clearances stay exact).
  p.push(mk('robot.chest', 'Upper chest plate', 'torso', box(v3(334, 1450, 0), v3(12, 55, 150), AXES_I, 6)));
  p.push(mk('robot.neck', 'Neck', 'neck', capsule(v3(456, 1460, 0), v3(454, 1545, 0), 44)));
  // Right arm hanging (−Z side)
  p.push(mk('robot.shoulder.r', 'Right shoulder actuator', 'shoulder-r', sphere(v3(456, 1410, -252), 72)));
  p.push(mk('robot.upperarm.r', 'Right upper arm', 'upperarm-r', capsule(v3(456, 1410, -252), v3(462, 1122, -262), 52)));
  p.push(mk('robot.elbow.r', 'Right elbow actuator', 'elbow-r', sphere(v3(462, 1122, -262), 56)));
  p.push(mk('robot.forearm.r', 'Right forearm', 'forearm-r', capsule(v3(462, 1122, -262), v3(456, 862, -262), 44)));
  p.push(mk('robot.hand.r', 'Right hand', 'hand-r', box(v3(456, 792, -262), v3(42, 62, 20), AXES_I, 12)));
  for (let f = 0; f < 4; f++) {
    const x = 428 + f * 19;
    p.push(mk(`robot.hand.r.f${f}`, 'Right hand digit', 'hand-r', capsule(v3(x, 735, -262), v3(x - 4, 680, -258), 8.5)));
  }
  // The left arm is articulated (see leftArm); only its shoulder actuator is fixed to the torso.
  p.push(mk('robot.shoulder.l', 'Left shoulder actuator', 'shoulder-l', sphere(SHOULDER_L, 72)));
  return p;
})();

const HEAD_STEP_RAD = 0.02;
const MAX_YAW = 0.55;
const MAX_PITCH = 0.35;

export interface RobotPose {
  readonly parts: readonly Part[];
  readonly headYaw: number;
  readonly headPitch: number;
}

/**
 * Articulated left arm: a two-bone chain from the shoulder to the wrist, then a palm and one pointing digit.
 * At rest it hangs at the robot's side; reaching, the digit lies along `reach.dir` with its tip at `reach.tip`.
 */
function leftArm(reach: RobotReach | undefined, dx: number, dy: number): Part[] {
  const S = v3(SHOULDER_L.x + dx, SHOULDER_L.y + dy, SHOULDER_L.z);
  const restWrist = v3(S.x + 6, S.y - (UPPER_ARM_MM + FOREARM_MM) + 6, S.z + 6);
  const down = v3(0, -1, 0);
  const t = reach ? clamp(reach.blend, 0, 1) : 0;
  const reachWrist = reach ? v3(reach.tip.x + reach.dir.x * (PALM_MM + DIGIT_MM), reach.tip.y + reach.dir.y * (PALM_MM + DIGIT_MM), reach.tip.z + reach.dir.z * (PALM_MM + DIGIT_MM)) : restWrist;
  const target = v3(restWrist.x + (reachWrist.x - restWrist.x) * t, restWrist.y + (reachWrist.y - restWrist.y) * t, restWrist.z + (reachWrist.z - restWrist.z) * t);
  const hand = reach ? normalize(v3(down.x + (-reach.dir.x - down.x) * t, down.y + (-reach.dir.y - down.y) * t, down.z + (-reach.dir.z - down.z) * t)) : down;
  // Two-bone IK with the elbow pushed outward and back.
  const to = sub(target, S);
  const raw = Math.hypot(to.x, to.y, to.z);
  const d = clamp(raw, Math.abs(UPPER_ARM_MM - FOREARM_MM) + 1, UPPER_ARM_MM + FOREARM_MM - 0.5);
  const u = normalize(to);
  const W = v3(S.x + u.x * d, S.y + u.y * d, S.z + u.z * d);
  const cosA = clamp((UPPER_ARM_MM ** 2 + d * d - FOREARM_MM ** 2) / (2 * UPPER_ARM_MM * d), -1, 1);
  const pole = v3(0.55, -0.35, 0.75);
  const pd = pole.x * u.x + pole.y * u.y + pole.z * u.z;
  const v = normalize(v3(pole.x - u.x * pd, pole.y - u.y * pd, pole.z - u.z * pd));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const E = v3(S.x + (u.x * cosA + v.x * sinA) * UPPER_ARM_MM, S.y + (u.y * cosA + v.y * sinA) * UPPER_ARM_MM, S.z + (u.z * cosA + v.z * sinA) * UPPER_ARM_MM);
  const along = (m: number) => v3(W.x + hand.x * m, W.y + hand.y * m, W.z + hand.z * m);
  const f = makeFrame(along(PALM_MM / 2), hand, Math.abs(hand.z) > 0.9 ? v3(0, 1, 0) : v3(0, 0, 1));
  return [
    mk('robot.upperarm.l', 'Left upper arm', 'upperarm-l', capsule(S, E, 52)),
    mk('robot.elbow.l', 'Left elbow actuator', 'elbow-l', sphere(E, 56)),
    mk('robot.forearm.l', 'Left forearm', 'forearm-l', capsule(E, W, 44)),
    mk('robot.wrist.l', 'Left wrist actuator', 'wrist-l', sphere(W, 40)),
    mk('robot.hand.l', 'Left hand', 'hand-l', box(along(PALM_MM / 2), v3(PALM_MM / 2, 20, 36), [f.x, f.y, f.z], 12)),
    mk(ROBOT_DIGIT_ID, 'Left hand pointing digit', 'hand-l', capsule(along(PALM_MM), along(PALM_MM + DIGIT_MM), DIGIT_RADIUS_MM)),
  ];
}

const HIP_Y = 905;
const KNEE_Y = 500;
const SHOULDER_R_PIVOT = v3(456, 1410, -252);
const BOB_MM = 14;

/** Rotates a point in the X–Y plane about a pivot (positive angle swings a point below the pivot toward −X, i.e. forward). */
function swing(p: Vec3, pivot: Vec3, angle: number): Vec3 {
  const c = Math.cos(-angle), s = Math.sin(-angle);
  const x = p.x - pivot.x, y = p.y - pivot.y;
  return v3(pivot.x + x * c - y * s, pivot.y + x * s + y * c, p.z);
}

function swingShape(shape: Shape, pivot: Vec3, angle: number, keepAxes = false): Shape {
  if (shape.kind === 'capsule') return capsule(swing(shape.a, pivot, angle), swing(shape.b, pivot, angle), shape.radius);
  const o = v3(0, 0, 0);
  const axes = keepAxes ? shape.axes : ([swing(shape.axes[0], o, angle), swing(shape.axes[1], o, angle), swing(shape.axes[2], o, angle)] as const);
  return box(swing(shape.center, pivot, angle), shape.half, axes, shape.round);
}

function shift(shape: Shape, dx: number, dy: number): Shape {
  if (shape.kind === 'capsule') return capsule(v3(shape.a.x + dx, shape.a.y + dy, shape.a.z), v3(shape.b.x + dx, shape.b.y + dy, shape.b.z), shape.radius);
  return box(v3(shape.center.x + dx, shape.center.y + dy, shape.center.z), shape.half, shape.axes, shape.round);
}

/** Applies the walking gait to one modelled part: legs swing about the hips and bend at the knee, the hanging arm counter-swings. */
function gaitShape(part: Part, phase: number, legAmp: number, armAmp: number): Shape {
  const m = /^robot\.(foot|shin|knee|thigh)\.(r|l)$/.exec(part.id);
  if (m && legAmp > 0) {
    const z = m[2] === 'r' ? -110 : 110;
    const ph = phase + (m[2] === 'l' ? Math.PI : 0);
    const hip = v3(ROBOT_HOME_X, HIP_Y, z);
    const theta = legAmp * Math.sin(ph);
    if (m[1] === 'thigh') return swingShape(part.shape, hip, theta);
    // Lower leg: swing with the thigh, then flex the knee while the leg travels forward.
    const knee = swing(v3(ROBOT_HOME_X, KNEE_Y, z), hip, theta);
    const flex = -legAmp * 1.3 * Math.max(0, Math.cos(ph));
    const lower = (sh: Shape, keep: boolean) => swingShape(swingShape(sh, hip, theta, keep), knee, flex, keep);
    return lower(part.shape, m[1] === 'foot');
  }
  if (armAmp > 0 && /^robot\.(upperarm|elbow|forearm|hand)\.r/.test(part.id)) return swingShape(part.shape, SHOULDER_R_PIVOT, armAmp * Math.sin(phase + Math.PI));
  return part.shape;
}

export function buildRobotPose(input: RobotPoseInput): RobotPose {
  const dx = (input.rootX ?? ROBOT_HOME_X) - ROBOT_HOME_X;
  const phase = input.gaitPhase ?? 0;
  const legAmp = input.legAmp ?? 0;
  const armAmp = input.armAmp ?? 0;
  const dy = legAmp > 0 ? BOB_MM * (legAmp / 0.36) * Math.abs(Math.sin(phase)) : 0;
  const arm = leftArm(input.reach, dx, dy);
  const moved = dx !== 0 || legAmp > 0 || armAmp > 0;
  const body = moved ? STATIC_ROBOT.map((p) => ({ ...p, shape: shift(gaitShape(p, phase, legAmp, armAmp), dx, dy) })) : STATIC_ROBOT;
  const headCenter = v3(ROBOT_HEAD_CENTER.x + dx, ROBOT_HEAD_CENTER.y + dy, ROBOT_HEAD_CENTER.z);
  const d = sub(input.lookAt, headCenter);
  // Head tracking moves in 0.02 rad (~1.1°) steps: the head's cells are then rebuilt only when it has
  // visibly turned, not on every frame.
  const yaw = Math.round(clamp(Math.atan2(d.z, -d.x), -MAX_YAW, MAX_YAW) / HEAD_STEP_RAD) * HEAD_STEP_RAD;
  const pitch = Math.round(clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -MAX_PITCH, MAX_PITCH) / HEAD_STEP_RAD) * HEAD_STEP_RAD;
  const forward = normalize(v3(-Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)));
  const f = makeFrame(headCenter, forward, v3(0, 1, 0));
  const head = mk('robot.head', 'Head / sensor module', 'head', box(headCenter, v3(88, 104, 94), [f.x, f.y, f.z], 40));
  return { parts: [...body, ...arm, head], headYaw: yaw, headPitch: pitch };
}

const REACH_TOLERANCE_MM = 0.5;
const isReachingArm = (p: Part): boolean => /^robot\.(forearm|wrist|hand)\.l/.test(p.id);
const isTrunk = (p: Part): boolean => /^robot\.(torso|chest|waist|pelvis|neck|head)$/.test(p.id);

/**
 * Whether a fully raised reach can really be held: the arm is long enough to put the digit's end on the
 * commanded point, and the forearm and hand stay clear of the robot's own trunk.
 */
export function canHoldReach(input: RobotPoseInput): boolean {
  if (!input.reach) return true;
  const parts = buildRobotPose({ ...input, reach: { ...input.reach, blend: 1 } }).parts;
  const digit = parts.find((p) => p.id === ROBOT_DIGIT_ID);
  if (!digit || digit.shape.kind !== 'capsule') return false;
  const end = digit.shape.b, tip = input.reach.tip;
  if (Math.hypot(end.x - tip.x, end.y - tip.y, end.z - tip.z) > REACH_TOLERANCE_MM) return false;
  const clearance = minPartDistance(parts.filter(isReachingArm), parts.filter(isTrunk));
  return clearance !== null && clearance.distance > 0;
}
