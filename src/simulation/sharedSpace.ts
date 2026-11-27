import { ENV_CELL_MM, envIndex, envKey } from '../occupancy/environment';
import { keyCenter, unpackKey } from '../grid/hierarchy';
import { voxelizeShape } from '../occupancy/voxelizer';
import type { Part } from '../geometry/primitives';
import type { ActiveCell } from '../occupancy/occupancyEngine';
import { ENTITY_BIT } from '../occupancy/occupancyEngine';
import { FRAME_SEC } from '../spatial/units';
import type { RobotMotion } from './scenarios';

/**
 * Shared-space planning, done purely on cells. The cells a person occupies, grown by a safety margin,
 * are off-limits. The robot looks along its lane, cell by cell, and its speed follows the free distance:
 * it slows as the free cells run out, stops at the margin, and backs away if the margin moves onto it.
 */

/** Safety margin around a person, in 50 mm cells (3 cells = 150 mm). */
export const KEEP_OUT_CELLS = 3;
export const LOOKAHEAD_CELLS = 24;
/** Cells at or below this height (100 mm) are floor-level and do not block walking. */
const MIN_BODY_J = 2;
const MAX_SPEED = 650;
const RETREAT_SPEED = 260;
const ACCEL = 1600;
const STRIDE_MM = 560;

export type PlanState = 'advancing' | 'slowing' | 'holding' | 'retreating';

export interface RobotPlan {
  /** Free distance ahead of the robot before a blocked cell, in mm (capped at the look-ahead). */
  readonly freeMm: number;
  /** Signed speed along X in mm/s (negative = walking forward, toward −X). */
  readonly speed: number;
  readonly state: PlanState;
  /** What the first blocked cell belongs to. */
  readonly blockedBy: 'person' | 'room' | null;
}

/** 50 mm cell set of one entity, taken from the active cells of any level (cells below 100 mm are skipped). */
/**
 * @param counts optional filter on the parts reaching into a cell: the cell is taken only if at least one of them counts
 *   (used to leave the robot's reaching arm, and cells it shares with the person's finger, out of the walking plan).
 */
export function coarseCells(cells: ReadonlyMap<number, ActiveCell>, entity: 'human' | 'robot', counts?: (partIndex: number) => boolean): Set<number> {
  const out = new Set<number>();
  const bit = ENTITY_BIT[entity];
  for (const c of cells.values()) {
    if (!(c.entityMask & bit)) continue;
    if (counts && !c.cand.some(counts)) continue;
    const p = keyCenter(c.key);
    const j = Math.floor(p.y / ENV_CELL_MM);
    if (j < MIN_BODY_J) continue;
    out.add(envKey(Math.floor(p.x / ENV_CELL_MM), j, Math.floor(p.z / ENV_CELL_MM)));
  }
  return out;
}

/**
 * The robot body's 50 mm cells, voxelized directly from its parts (everything except the reaching arm).
 * Equivalent to reading them back from the cell map, without scanning every cell in the scene each frame.
 */
export function robotBodyCells(parts: readonly Part[]): Set<number> {
  const out = new Set<number>();
  for (const part of parts) {
    if (part.entityId !== 'robot' || isReachingArm(part.id)) continue;
    const { keys } = voxelizeShape(part.shape, 0);
    for (let n = 0; n < keys.length; n++) {
      const u = unpackKey(keys[n]);
      if (u.j >= MIN_BODY_J) out.add(envKey(u.i, u.j, u.k));
    }
  }
  return out;
}

/** Parts of the robot's body that the walking plan is responsible for (everything except the reaching arm). */
export function robotBodyFilter(parts: readonly { id: string; entityId: string }[]): (partIndex: number) => boolean {
  return (p) => parts[p]?.entityId === 'robot' && !isReachingArm(parts[p].id);
}

/** The robot's left arm reaches under its own controller, so it is left out of the walking plan. */
export function isReachingArm(partId: string): boolean {
  return /^robot\.(upperarm|elbow|forearm|wrist|hand)\.l/.test(partId);
}

/** Grows a cell set by n cells in every direction (separable: X, then Y, then Z). */
export function dilate(cells: ReadonlySet<number>, n: number): Set<number> {
  let cur: ReadonlySet<number> = cells;
  for (let axis = 0; axis < 3; axis++) {
    const next = new Set<number>();
    for (const key of cur) {
      const { i, j, k } = envIndex(key);
      for (let d = -n; d <= n; d++) next.add(axis === 0 ? envKey(i + d, j, k) : axis === 1 ? envKey(i, j + d, k) : envKey(i, j, k + d));
    }
    cur = next;
  }
  return cur as Set<number>;
}

export interface Lookahead {
  /** Number of whole free cells ahead (0 = the next cell is blocked); −1 = the robot is already inside a blocked cell. */
  readonly freeCells: number;
  readonly blockedBy: 'person' | 'room' | null;
}

/** Slides the robot's cells forward (toward −X) one cell at a time until one lands on a blocked cell. */
export function lookAhead(robot: ReadonlySet<number>, keepOut: ReadonlySet<number>, room: ReadonlySet<number> | null): Lookahead {
  // Sliding forward, only the leading cell of each (height, depth) row can reach a blocked cell first —
  // unless the robot is already inside one, which is checked on all of its cells.
  const front = new Map<number, number>();
  for (const key of robot) {
    if (keepOut.has(key)) return { freeCells: -1, blockedBy: 'person' };
    const { i, j, k } = envIndex(key);
    if (room && j >= MIN_BODY_J && room.has(key)) return { freeCells: -1, blockedBy: 'room' };
    const row = j * 4096 + k + 2048;
    const cur = front.get(row);
    if (cur === undefined || i < cur) front.set(row, i);
  }
  const rows = [...front].map(([row, i]) => ({ i, j: Math.floor(row / 4096), k: (row % 4096) - 2048 }));
  for (let step = 1; step <= LOOKAHEAD_CELLS; step++) {
    for (const { i, j, k } of rows) {
      const key = envKey(i - step, j, k);
      if (keepOut.has(key)) return { freeCells: step - 1, blockedBy: 'person' };
      if (room && j >= MIN_BODY_J && room.has(key)) return { freeCells: step - 1, blockedBy: 'room' };
    }
  }
  return { freeCells: LOOKAHEAD_CELLS, blockedBy: null };
}

/** One 60 Hz planning step: free distance → target speed → new root position and gait. */
export function stepRobot(prev: { motion: RobotMotion; plan: RobotPlan | null }, look: Lookahead): { motion: RobotMotion; plan: RobotPlan } {
  const freeMm = Math.max(0, look.freeCells) * ENV_CELL_MM;
  const inside = look.freeCells < 0;
  // Proportional approach: full speed with ≥ 450 mm free, creeping near the margin, zero in the last cell.
  const target = inside ? RETREAT_SPEED : -Math.min(MAX_SPEED, Math.max(0, freeMm - ENV_CELL_MM) * 1.6);
  const last = prev.plan?.speed ?? 0;
  const maxStep = ACCEL * FRAME_SEC;
  const speed = Math.abs(target - last) <= maxStep ? target : last + Math.sign(target - last) * maxStep;
  const dx = speed * FRAME_SEC;
  const walk = Math.min(1, Math.abs(speed) / 450);
  const state: PlanState = inside ? 'retreating' : Math.abs(speed) < 5 ? 'holding' : freeMm < 450 ? 'slowing' : 'advancing';
  return {
    motion: {
      rootX: (prev.motion.rootX ?? 0) + dx,
      gaitPhase: (prev.motion.gaitPhase ?? 0) + (Math.PI * -dx) / STRIDE_MM,
      legAmp: 0.36 * walk,
      armAmp: 0.32 * walk,
    },
    plan: { freeMm, speed, state, blockedBy: look.blockedBy },
  };
}
