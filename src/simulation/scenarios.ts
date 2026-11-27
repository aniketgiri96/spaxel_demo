import type { Vec3 } from '../spatial/types';
import { NS_PER_SEC } from '../spatial/units';
import { lerp, v3 } from '../geometry/vec';
import { POINTING_CURLS, RELAXED_CURLS, curlsWithIndex, buildHumanPose } from './human';
import type { Curls, HumanPose, HumanPoseInput } from './human';
import type { RobotPoseInput, RobotReach } from './robot';
import { DIGIT_RADIUS_MM } from './robot';
import { HOME_POSE, contactRootX } from './approach';
import { closedCatmullRom, monotoneCubic, smoothstep } from './curves';

export type ScenarioId = 'static' | 'finger' | 'approach' | 'trajectory' | 'shared' | 'follow' | 'manual' | 'session';

/** Robot pose inputs a scenario controls (everything except the head's look-at target). */
export type RobotMotion = Omit<RobotPoseInput, 'lookAt'>;

export interface Scenario {
  readonly id: ScenarioId;
  readonly index: number;
  readonly name: string;
  readonly summary: string;
  readonly durationNs: number;
  /** Pure pose function for scripted scenarios; null for manual control. */
  readonly poseAt: ((tNs: number) => HumanPoseInput) | null;
  /** Robot root / gait for the frame. Omitted = the robot keeps its previous pose. */
  readonly robotAt?: (tNs: number) => RobotMotion;
  /** The robot plans its own motion from the cells each frame (see sharedSpace.ts); `robotStart` is its first pose. */
  readonly reactive?: boolean;
  readonly robotStart?: RobotMotion;
  /** Left-arm reach for the frame (the robot touching something on purpose). */
  readonly reachAt?: (tNs: number) => RobotReach | undefined;
  /** Automatically replay from temporal history after the live run completes. */
  readonly autoReplay: boolean;
}

const sec = (s: number) => Math.round(s * NS_PER_SEC);

/**
 * Keyframes (seconds, mm of clearance between the robot and the fingertip) for the main scenario: the robot
 * walks in from 1.5 m, slows, touches the fingertip, holds, and steps back. Each threshold lands on an exact frame.
 */
export const APPROACH_DISTANCE_KEYS: readonly (readonly [number, number])[] = [
  [0, 1500], [0.4, 1500], [2.2, 200], [3.0, 100], [4.6, 50], [6.0, 20], [7.0, 10], [8.2, 0], [9.4, 0], [12.2, 200], [13.0, 200],
];

const STRIDE_MM = 560;
const MAX_LEG_AMP = 0.36;
const MAX_ARM_AMP = 0.32;

/** Robot standing still with the given clearance to the home fingertip. */
export function standingRobot(clearanceMm: number): RobotMotion {
  return { rootX: contactRootX() + clearanceMm };
}

function staticScenario(): Scenario {
  return {
    id: 'static', index: 1, name: 'Static occupancy', summary: 'Nothing moves. Inspect occupied cells and grid coordinates.',
    durationNs: sec(6), autoReplay: false,
    poseAt: () => HOME_POSE,
    robotAt: () => standingRobot(120),
  };
}

function fingerScenario(): Scenario {
  let wrist: Vec3 | null = null;
  const ext = (t: number) => smoothstep(0.6, 2.4, t) - smoothstep(3.6, 5.4, t) + smoothstep(6.2, 8.0, t) - smoothstep(9.0, 10.6, t);
  return {
    id: 'finger', index: 2, name: 'Finger movement', summary: 'The index finger extends and retracts; watch cell ENTERED / EXITED transitions.',
    durationNs: sec(11.5), autoReplay: false,
    poseAt: (tNs) => {
      wrist ??= buildHumanPose(HOME_POSE).wrist;
      const e = ext(tNs / NS_PER_SEC);
      const idx = RELAXED_CURLS[1].map((c, n) => c + (POINTING_CURLS[1][n] - c) * e);
      return { anchor: 'wrist', point: wrist, curls: curlsWithIndex(POINTING_CURLS, idx) };
    },
    robotAt: () => standingRobot(110),
  };
}

function approachScenario(): Scenario {
  const clearance = monotoneCubic(APPROACH_DISTANCE_KEYS);
  const start = APPROACH_DISTANCE_KEYS[0][1];
  return {
    id: 'approach', index: 3, name: 'Human–robot approach', summary: 'The robot walks up to the human\'s outstretched fingertip, reaches a contact candidate, then steps back.',
    durationNs: sec(13), autoReplay: true,
    poseAt: () => HOME_POSE,
    robotAt: (tNs) => {
      const t = tNs / NS_PER_SEC;
      const g = clearance(t);
      const speed = Math.abs(clearance(t + 1 / 120) - clearance(t - 1 / 120)) * 60;
      return {
        rootX: contactRootX() + g,
        gaitPhase: (Math.PI * (start - g)) / STRIDE_MM,
        // Steps shorten as the robot slows; the arm stops swinging once it is close, so the closing distance is exact.
        legAmp: MAX_LEG_AMP * Math.min(1, speed / 450),
        armAmp: MAX_ARM_AMP * Math.min(1, speed / 450) * smoothstep(250, 700, g),
      };
    },
  };
}

/** Curved X/Y/Z path of the fingertip in front of the standing robot (clearance verified by unit test). */
export const TRAJECTORY_POINTS: readonly Vec3[] = [
  v3(150, 1400, 120), v3(205, 1455, 185), v3(250, 1420, 130), v3(255, 1360, 60),
  v3(225, 1315, 40), v3(175, 1345, 105), v3(135, 1390, 90),
];
export const TRAJECTORY_ROBOT_CLEARANCE_MM = 40;

function trajectoryScenario(): Scenario {
  const path = closedCatmullRom(TRAJECTORY_POINTS);
  const durS = 12;
  return {
    id: 'trajectory', index: 4, name: '3D trajectory', summary: 'The fingertip follows a curved path through X, Y and Z; the full path and spaxel history are kept.',
    durationNs: sec(durS), autoReplay: false,
    poseAt: (tNs) => {
      const t = tNs / NS_PER_SEC;
      const u = smoothstep(0, durS, t) * 0.999999;
      return { anchor: 'tip', point: path(u), curls: POINTING_CURLS };
    },
    robotAt: () => standingRobot(TRAJECTORY_ROBOT_CLEARANCE_MM),
  };
}

/**
 * Shared space: the robot walks its lane and plans from the cells. The person holds a hand out, pulls it back
 * (the robot's free space grows and it advances), then reaches forward (the keep-out zone moves onto the
 * robot and it backs away).
 */
/** When the touch begins (s), and the clearance (mm) between the robot's digit and the fingertip from then on. */
export const TOUCH_START_S = 15.5;
export const TOUCH_RAISE_S = 1.4;
export const TOUCH_GAP_KEYS: readonly (readonly [number, number])[] = [
  [0, 200], [1.4, 200], [2.4, 100], [3.4, 50], [4.2, 20], [4.8, 10], [5.6, 0], [6.8, 0], [7.8, 200], [9.4, 200],
];
const TOUCH_LOWER_FROM_S = 8.0;
const TOUCH_END_S = 9.4;

function sharedScenario(): Scenario {
  const tipX = monotonePiecewise([[0, 240], [7.0, 240], [8.4, 60], [11.4, 60], [12.6, 210], [25, 210]]);
  const gap = monotoneCubic(TOUCH_GAP_KEYS);
  const poseAt = (tNs: number): HumanPoseInput => ({ anchor: 'tip', point: v3(tipX(tNs / NS_PER_SEC), HOME_POSE.point.y, HOME_POSE.point.z), curls: POINTING_CURLS });
  return {
    id: 'shared', index: 5, name: 'Shared space', summary: 'The robot yields space to the person cell by cell, then reaches out and touches their fingertip.',
    durationNs: sec(TOUCH_START_S + TOUCH_END_S), autoReplay: false, reactive: true,
    robotStart: { rootX: contactRootX() + 1500, gaitPhase: 0, legAmp: 0, armAmp: 0 },
    poseAt,
    // The digit travels along the line of the person's finger, so the clearance between the two tips is exact.
    reachAt: (tNs) => {
      const t = tNs / NS_PER_SEC - TOUCH_START_S;
      if (t <= 0) return undefined;
      const human = buildHumanPose(poseAt(tNs));
      const dir = human.fingertipDir;
      const clear = gap(t) + DIGIT_RADIUS_MM;
      return {
        tip: v3(human.fingertip.x + dir.x * clear, human.fingertip.y + dir.y * clear, human.fingertip.z + dir.z * clear),
        dir,
        blend: smoothstep(0, TOUCH_RAISE_S, t) - smoothstep(TOUCH_LOWER_FROM_S, TOUCH_END_S, t),
      };
    },
  };
}

/** Clearance the robot's digit keeps from the fingertip while it follows it (1 cm). */
export const FOLLOW_GAP_MM = 10;
/** From this time on (s) the digit has closed in and holds the gap. */
export const FOLLOW_SETTLED_S = 3;
const FOLLOW_START_GAP_MM = 150;
const FOLLOW_RAISE_S = 1.4;
/** The robot stands far enough back for its whole hand to fit between its chest and the person's finger. */
const FOLLOW_ROBOT_CLEARANCE_MM = 300;
const FOLLOW_DURATION_S = 14;

/**
 * Follow: the person's fingertip traces the 3D path and its position is handed to the robot every frame.
 * The robot answers by moving its own digit along the same path, holding the tip 10 mm off the fingertip.
 */
function followScenario(): Scenario {
  const path = closedCatmullRom(TRAJECTORY_POINTS);
  const gap = monotoneCubic([[0, FOLLOW_START_GAP_MM], [FOLLOW_RAISE_S, FOLLOW_START_GAP_MM], [FOLLOW_SETTLED_S, FOLLOW_GAP_MM], [FOLLOW_DURATION_S, FOLLOW_GAP_MM]]);
  const poseAt = (tNs: number): HumanPoseInput => {
    // The hand waits while the robot closes in, then travels the loop once.
    const u = smoothstep(FOLLOW_SETTLED_S, FOLLOW_DURATION_S, tNs / NS_PER_SEC) * 0.999999;
    return { anchor: 'tip', point: path(u), curls: POINTING_CURLS };
  };
  return {
    id: 'follow', index: 6, name: 'Robot follows hand', summary: 'The fingertip position is sent to the robot, whose digit traces the same path 10 mm away.',
    durationNs: sec(FOLLOW_DURATION_S), autoReplay: false,
    poseAt,
    robotAt: () => standingRobot(FOLLOW_ROBOT_CLEARANCE_MM),
    reachAt: (tNs) => {
      const t = tNs / NS_PER_SEC;
      return followReach(buildHumanPose(poseAt(tNs)), { gapMm: gap(t), blend: smoothstep(0, FOLLOW_RAISE_S, t) });
    },
  };
}

/** How far the robot's arm is raised (0..1) and the clearance its digit currently keeps from the fingertip. */
export interface FollowState {
  readonly blend: number;
  readonly gapMm: number;
}

/** Where the robot's digit goes for a fingertip: on the line of the finger, `gapMm` beyond its tip. */
export function followReach(human: Pick<HumanPose, 'fingertip' | 'fingertipDir'>, state: FollowState): RobotReach {
  const dir = human.fingertipDir;
  const clear = state.gapMm + DIGIT_RADIUS_MM;
  return {
    tip: v3(human.fingertip.x + dir.x * clear, human.fingertip.y + dir.y * clear, human.fingertip.z + dir.z * clear),
    dir,
    blend: state.blend,
  };
}

/** The follow state the robot is heading for: arm fully raised, digit at the 10 mm gap. */
export const FOLLOW_TARGET: FollowState = { blend: 1, gapMm: FOLLOW_GAP_MM };
const FOLLOW_CLOSE_MM_PER_S = (FOLLOW_START_GAP_MM - FOLLOW_GAP_MM) / (FOLLOW_SETTLED_S - FOLLOW_RAISE_S);

/** One step of following under manual control: finish raising the arm, then close in to the gap and hold it. */
export function stepFollow(state: FollowState, dtSec: number): FollowState {
  const blend = Math.min(1, state.blend + dtSec / FOLLOW_RAISE_S);
  const gapMm = blend < 1 ? state.gapMm : Math.max(FOLLOW_GAP_MM, state.gapMm - FOLLOW_CLOSE_MM_PER_S * dtSec);
  return { blend, gapMm };
}

function monotonePiecewise(keys: readonly (readonly [number, number])[]): (t: number) => number {
  return monotoneCubic(keys);
}

export const MANUAL_MAX_NS = sec(120);

function manualScenario(): Scenario {
  return {
    id: 'manual', index: 0, name: 'Manual exploration', summary: 'Drag the fingertip or use the position controls. Movement is recorded on the timeline.',
    durationNs: MANUAL_MAX_NS, autoReplay: false, poseAt: null,
  };
}

export function createScenario(id: ScenarioId): Scenario {
  switch (id) {
    case 'static': return staticScenario();
    case 'finger': return fingerScenario();
    case 'approach': return approachScenario();
    case 'trajectory': return trajectoryScenario();
    case 'shared': return sharedScenario();
    case 'follow': return followScenario();
    case 'manual': return manualScenario();
    case 'session': throw new Error('Session scenarios are created from recorded inputs');
  }
}

/** Replays recorded pose inputs (e.g. a saved session) through the full spatial pipeline. */
export function createRecordedScenario(name: string, inputs: readonly HumanPoseInput[], robots?: readonly RobotMotion[]): Scenario {
  if (inputs.length === 0) throw new Error('Recorded session has no frames');
  const at = (tNs: number) => Math.min(inputs.length - 1, Math.floor((tNs * 60) / NS_PER_SEC + 1e-6));
  return {
    id: 'session', index: 0, name, summary: 'Saved session reconstructed from recorded pose inputs.',
    durationNs: Math.round(((inputs.length - 1) * NS_PER_SEC) / 60), autoReplay: false,
    poseAt: (tNs) => inputs[at(tNs)],
    robotAt: robots && robots.length === inputs.length ? (tNs) => robots[at(tNs)] : undefined,
  };
}

export const SCENARIO_LIST: readonly { id: ScenarioId; index: number; name: string }[] = [
  { id: 'static', index: 1, name: 'Static occupancy' },
  { id: 'finger', index: 2, name: 'Finger movement' },
  { id: 'approach', index: 3, name: 'Human–robot approach' },
  { id: 'trajectory', index: 4, name: '3D trajectory' },
  { id: 'shared', index: 5, name: 'Shared space' },
  { id: 'follow', index: 6, name: 'Robot follows hand' },
];

/** Exponential approach of a manual target, deterministic per fixed step. */
export function smoothToward(current: Vec3, target: Vec3, dtSec: number, tauSec = 0.09): Vec3 {
  return lerp(current, target, 1 - Math.exp(-dtSec / tauSec));
}

export function defaultCurls(): Curls {
  return POINTING_CURLS;
}
