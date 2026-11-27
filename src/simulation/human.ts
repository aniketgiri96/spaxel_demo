import type { Vec3 } from '../spatial/types';
import { box, capsule, sphere } from '../geometry/primitives';
import type { Part, Shape, Surface } from '../geometry/primitives';
import {
  add, addScaled, clamp, cross, distance, dot, frameDirToWorld, frameToWorld, length, makeFrame, normalize,
  rotateAround, scale, sub, v3,
} from '../geometry/vec';
import type { Frame } from '../geometry/vec';

/**
 * Procedural human (≈1750 mm) standing at x≈-455 facing +X. Right arm (+Z side) is articulated by
 * an analytic two-bone IK so the hand stays attached while the index fingertip follows a target.
 */

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
export type FingerName = (typeof FINGERS)[number];
/** Joint flexion angles (radians) per finger, proximal → distal. */
export type Curls = readonly [readonly number[], readonly number[], readonly number[], readonly number[], readonly number[]];

export interface HumanPoseInput {
  /** What the target point drives: the index fingertip surface point or the wrist joint. */
  readonly anchor: 'tip' | 'wrist';
  readonly point: Vec3;
  readonly curls: Curls;
}

export const SHOULDER_R: Vec3 = v3(-455, 1405, 200);
const UPPER_ARM_MM = 300;
const FOREARM_MM = 265;
const ELBOW_POLE: Vec3 = normalize(v3(-0.1, -1, 0.55));
const AXES_I = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)] as const;

/** Constant palm-down hand orientation: pointing straight ahead (+X), level with the shoulder. */
export const HAND_FORWARD: Vec3 = v3(1, 0, 0);
const SHOULDER_RADIUS_MM = 58;
/** Resting fingertip position: arm held out with the hand level with the top of the shoulder, slightly toward the body's midline. */
export const HOME_TIP: Vec3 = v3(240, SHOULDER_R.y + SHOULDER_RADIUS_MM, 110);
const HAND_UP_HINT: Vec3 = v3(0, 1, 0);

export const POINTING_CURLS: Curls = [
  [0.55, 0.45, 0.3],
  [0.04, 0.05, 0.03],
  [1.45, 1.6, 0.95],
  [1.5, 1.6, 0.95],
  [1.5, 1.5, 0.9],
];

export const RELAXED_CURLS: Curls = [
  [0.35, 0.3, 0.2],
  [1.15, 1.35, 0.85],
  [1.45, 1.6, 0.95],
  [1.5, 1.6, 0.95],
  [1.5, 1.5, 0.9],
];

interface FingerSpec {
  readonly name: FingerName;
  readonly label: string;
  readonly base: Vec3;
  readonly dir: Vec3;
  readonly bendAxis: Vec3;
  readonly lengths: readonly number[];
  readonly radii: readonly number[];
}

const PHALANX = ['proximal', 'middle', 'distal'] as const;

const FINGER_SPECS: readonly FingerSpec[] = [
  { name: 'thumb', label: 'Thumb', base: v3(22, -8, -34), dir: normalize(v3(0.62, -0.32, -0.72)), bendAxis: normalize(v3(0.15, -1, 0.1)), lengths: [38, 30, 24], radii: [11.5, 10, 9] },
  { name: 'index', label: 'Index finger', base: v3(100, 2, -27), dir: normalize(v3(1, 0, -0.04)), bendAxis: v3(0, 0, -1), lengths: [46, 26, 22], radii: [9.5, 8.6, 7.8] },
  { name: 'middle', label: 'Middle finger', base: v3(103, 2, -8), dir: v3(1, 0, 0), bendAxis: v3(0, 0, -1), lengths: [50, 30, 23], radii: [9.8, 8.9, 8] },
  { name: 'ring', label: 'Ring finger', base: v3(99, 1, 11), dir: normalize(v3(1, 0, 0.05)), bendAxis: v3(0, 0, -1), lengths: [47, 29, 22], radii: [9.2, 8.4, 7.6] },
  { name: 'little', label: 'Little finger', base: v3(91, 0, 28), dir: normalize(v3(1, 0, 0.12)), bendAxis: v3(0, 0, -1), lengths: [37, 21, 19], radii: [8, 7.4, 6.8] },
];

interface LocalSegment { readonly a: Vec3; readonly b: Vec3; readonly r: number }

function fingerLocalSegments(spec: FingerSpec, curls: readonly number[]): LocalSegment[] {
  const segs: LocalSegment[] = [];
  let p = spec.base;
  let dir = spec.dir;
  for (let n = 0; n < spec.lengths.length; n++) {
    dir = normalize(rotateAround(dir, spec.bendAxis, curls[n] ?? 0));
    const next = addScaled(p, dir, spec.lengths[n]);
    segs.push({ a: p, b: next, r: spec.radii[n] });
    p = next;
  }
  return segs;
}

/** Index fingertip surface point in hand-local coordinates for a given curl set. */
export function indexTipLocal(curls: Curls): Vec3 {
  const segs = fingerLocalSegments(FINGER_SPECS[1], curls[1]);
  const last = segs[segs.length - 1];
  return addScaled(last.b, normalize(sub(last.b, last.a)), last.r);
}

export interface HumanPose {
  readonly parts: readonly Part[];
  readonly fingertip: Vec3;
  readonly fingertipDir: Vec3;
  readonly wrist: Vec3;
  readonly elbow: Vec3;
  readonly palmCenter: Vec3;
  readonly handFrame: Frame;
  /** False when IK had to clamp: the requested target was out of reach. */
  readonly reachable: boolean;
}

function mk(id: string, name: string, group: string, shape: Shape, surface: Surface = 'skin'): Part {
  return { id, name, entityId: 'human', group, shape, surface };
}

/**
 * Static body parts never change; computed once. A clothed adult (~1750 mm): head with hair, face
 * features and ears, a narrower neck, chest tapering to the waist, and limbs that taper at the ankle.
 * Every feature is a real primitive, so it is voxelized and measured like the rest of the body.
 */
const STATIC_BODY: readonly Part[] = (() => {
  const parts: Part[] = [];
  for (const [side, z, label] of [['l', -100, 'Left'], ['r', 100, 'Right']] as const) {
    const hz = z * 0.95;
    parts.push(mk(`human.foot.${side}`, `${label} shoe`, 'body', box(v3(-420, 36, z), v3(128, 36, 46), AXES_I, 24), 'shoe'));
    parts.push(mk(`human.ankle.${side}`, `${label} lower leg`, 'body', capsule(v3(-455, 90, z), v3(-453, 300, z), 40), 'trousers'));
    parts.push(mk(`human.shin.${side}`, `${label} calf`, 'body', capsule(v3(-453, 300, z), v3(-452, 480, z), 54), 'trousers'));
    parts.push(mk(`human.thigh.${side}`, `${label} thigh`, 'body', capsule(v3(-452, 480, z), v3(-456, 890, hz), 74), 'trousers'));
  }
  parts.push(mk('human.pelvis', 'Pelvis', 'body', box(v3(-456, 955, 0), v3(100, 90, 166), AXES_I, 70), 'trousers'));
  parts.push(mk('human.abdomen', 'Abdomen', 'body', box(v3(-456, 1120, 0), v3(96, 115, 150), AXES_I, 75), 'shirt'));
  parts.push(mk('human.torso', 'Chest', 'body', box(v3(-456, 1300, 0), v3(112, 125, 180), AXES_I, 85), 'shirt'));
  parts.push(mk('human.neck', 'Neck', 'body', capsule(v3(-456, 1425, 0), v3(-450, 1520, 0), 36)));
  parts.push(mk('human.head', 'Head', 'body', capsule(v3(-446, 1585, 0), v3(-446, 1662, 0), 78)));
  parts.push(mk('human.hair', 'Hair', 'body', capsule(v3(-462, 1650, 0), v3(-458, 1672, 0), 82), 'hair'));
  parts.push(mk('human.nose', 'Nose', 'body', capsule(v3(-372, 1608, 0), v3(-362, 1590, 0), 9)));
  for (const [side, z, label] of [['l', -1, 'Left'], ['r', 1, 'Right']] as const) {
    parts.push(mk(`human.ear.${side}`, `${label} ear`, 'body', sphere(v3(-450, 1612, z * 80), 13)));
    parts.push(mk(`human.eye.${side}`, `${label} eye`, 'body', sphere(v3(-374, 1632, z * 28), 7), 'eye'));
  }
  parts.push(mk('human.shoulder.l', 'Left shoulder', 'body', sphere(v3(-455, 1405, -200), 58), 'shirt'));
  parts.push(mk('human.upperarm.l', 'Left upper arm', 'body', capsule(v3(-455, 1405, -200), v3(-468, 1108, -214), 45), 'shirt'));
  parts.push(mk('human.forearm.l', 'Left forearm', 'body', capsule(v3(-468, 1108, -214), v3(-452, 846, -214), 36)));
  const lf = makeFrame(v3(-452, 846, -214), v3(0, -1, 0), v3(1, 0, 0));
  parts.push(mk('human.hand.l', 'Left hand', 'body', box(frameToWorld(lf, v3(52, 0, 0)), v3(52, 15, 42), [lf.x, lf.y, lf.z], 13)));
  for (const s of FINGER_SPECS.slice(1)) {
    fingerLocalSegments(s, [0.25, 0.3, 0.2]).forEach((seg, n) => {
      parts.push(mk(`human.hand.l.${s.name}.${n}`, `Left ${s.label.toLowerCase()}`, 'body',
        capsule(frameToWorld(lf, seg.a), frameToWorld(lf, seg.b), seg.r)));
    });
  }
  parts.push(mk('human.shoulder.r', 'Right shoulder', 'arm', sphere(SHOULDER_R, SHOULDER_RADIUS_MM), 'shirt'));
  return parts;
})();

/** Analytic two-bone IK: returns elbow position and the (possibly clamped) wrist. */
export function solveArmIk(shoulder: Vec3, wristTarget: Vec3): { elbow: Vec3; wrist: Vec3; reachable: boolean } {
  const toW = sub(wristTarget, shoulder);
  const raw = length(toW);
  const minR = Math.abs(UPPER_ARM_MM - FOREARM_MM) + 1;
  const maxR = UPPER_ARM_MM + FOREARM_MM - 0.5;
  const d = clamp(raw, minR, maxR);
  const u = normalize(toW);
  const wrist = addScaled(shoulder, u, d);
  const cosA = clamp((UPPER_ARM_MM ** 2 + d * d - FOREARM_MM ** 2) / (2 * UPPER_ARM_MM * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const vRaw = sub(ELBOW_POLE, scale(u, dot(ELBOW_POLE, u)));
  const v = length(vRaw) > 1e-6 ? normalize(vRaw) : normalize(cross(u, v3(0, 0, 1)));
  const elbow = add(shoulder, add(scale(u, UPPER_ARM_MM * cosA), scale(v, UPPER_ARM_MM * sinA)));
  return { elbow, wrist, reachable: raw >= minR && raw <= maxR };
}

export function buildHumanPose(input: HumanPoseInput): HumanPose {
  const frame0 = makeFrame(v3(0, 0, 0), HAND_FORWARD, HAND_UP_HINT);
  const tipLocal = indexTipLocal(input.curls);
  const wristTarget = input.anchor === 'wrist' ? input.point : sub(input.point, frameDirToWorld(frame0, tipLocal));
  const ik = solveArmIk(SHOULDER_R, wristTarget);
  const hand: Frame = { ...frame0, origin: ik.wrist };
  const parts: Part[] = [...STATIC_BODY];
  parts.push(mk('human.upperarm.r', 'Right upper arm', 'arm', capsule(SHOULDER_R, ik.elbow, 45), 'shirt'));
  parts.push(mk('human.forearm.r', 'Right forearm', 'arm', capsule(ik.elbow, ik.wrist, 37)));
  parts.push(mk('human.palm.r', 'Right palm', 'hand', box(frameToWorld(hand, v3(52, 0, 0)), v3(52, 15, 43), [hand.x, hand.y, hand.z], 13)));
  FINGER_SPECS.forEach((spec, f) => {
    fingerLocalSegments(spec, input.curls[f]).forEach((seg, n) => {
      parts.push(mk(`human.hand.r.${spec.name}.${PHALANX[n]}`, `${spec.label} · ${PHALANX[n]} phalanx`, `finger:${spec.name}`,
        capsule(frameToWorld(hand, seg.a), frameToWorld(hand, seg.b), seg.r)));
    });
  });
  const fingertip = frameToWorld(hand, tipLocal);
  const idx = fingerLocalSegments(FINGER_SPECS[1], input.curls[1]);
  const lastSeg = idx[idx.length - 1];
  const fingertipDir = normalize(frameDirToWorld(hand, sub(lastSeg.b, lastSeg.a)));
  return {
    parts,
    fingertip,
    fingertipDir,
    wrist: ik.wrist,
    elbow: ik.elbow,
    palmCenter: frameToWorld(hand, v3(52, 0, 0)),
    handFrame: hand,
    reachable: ik.reachable && (input.anchor === 'wrist' || distance(ik.wrist, wristTarget) < 0.01),
  };
}

export function fingerLabel(name: FingerName): string {
  return FINGER_SPECS.find((s) => s.name === name)?.label ?? name;
}

export function curlsWithIndex(base: Curls, indexCurl: readonly number[]): Curls {
  return [base[0], indexCurl, base[2], base[3], base[4]];
}
