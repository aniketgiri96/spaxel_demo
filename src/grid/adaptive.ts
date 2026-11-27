import type { Level, Vec3 } from '../spatial/types';
import { LEVEL_RESOLUTION_MM } from '../spatial/units';
import type { GridIndex } from '../spatial/types';

/** Resolution policy and hysteresis for adaptive refinement. */

export type ResolutionMode = 'coarse' | 'medium' | 'fine' | 'adaptive';

export interface RefineRegion {
  readonly center: Vec3;
  readonly radius: number;
  readonly level: Level;
  readonly reason: string;
  /** If set, the region refines only cells touched by that body (1 = human, 2 = robot); others keep their level. */
  readonly entityBit?: number;
}

export const ADAPTIVE_THRESHOLDS = {
  mediumEnterMm: 200,
  mediumExitMm: 230,
  fineEnterMm: 30,
  fineExitMm: 40,
} as const;

export interface AdaptiveLatch {
  readonly medium: boolean;
  readonly fine: boolean;
}

const ENTER_EPS_MM = 1e-3;

export const INITIAL_LATCH: AdaptiveLatch = { medium: false, fine: false };

/** Schmitt-trigger style latch: refine on entering a threshold, coarsen only after exceeding a wider one. */
export function stepLatch(prev: AdaptiveLatch, distanceMm: number): AdaptiveLatch {
  const t = ADAPTIVE_THRESHOLDS;
  // Strictly inside the enter threshold (1 µm tolerance) so a hand resting exactly at 200 mm stays coarse.
  const medium = prev.medium ? distanceMm <= t.mediumExitMm : distanceMm < t.mediumEnterMm - ENTER_EPS_MM;
  const fine = prev.fine ? distanceMm <= t.fineExitMm : distanceMm < t.fineEnterMm - ENTER_EPS_MM;
  return { medium, fine };
}

/** A ball that must be resolved finely together with a tip (e.g. the bounding sphere of one phalanx). */
export interface FocusSphere {
  readonly center: Vec3;
  readonly radius: number;
}

export interface RegionContext {
  readonly fingertip: Vec3;
  /** Bounding spheres of the tracked finger's segments: the whole finger is refined with its tip, knuckle included. */
  readonly fingerSpheres?: readonly FocusSphere[];
  /** Bounding spheres of the robot's reaching digit, refined together with `robotTip`. */
  readonly robotSpheres?: readonly FocusSphere[];
  readonly robotPoint: Vec3;
  readonly fingertipSelected: boolean;
  /** Tip of the robot's digit while its arm is raised to reach, otherwise null / undefined. */
  readonly robotTip?: Vec3 | null;
  /** Camera zoom focus: refine around the orbit target when the camera is close. */
  readonly zoom: { readonly center: Vec3; readonly level: Level } | null;
}

export function buildRegions(mode: ResolutionMode, latch: AdaptiveLatch, ctx: RegionContext): RefineRegion[] {
  const r: RefineRegion[] = [];
  if (mode === 'coarse') return r;
  if (ctx.zoom) r.push(zoomRegion(ctx.zoom.center, ctx.zoom.level));
  const out = buildModeRegions(mode, latch, ctx);
  // Snap region centres to the cell size they request: regions then stay identical for several frames,
  // so cells of parts that did not move are reused instead of being recomputed every frame.
  for (const reg of out) r.push({ ...reg, center: snap(reg.center, LEVEL_RESOLUTION_MM[reg.level]) });
  return r;
}

function snap(p: Vec3, step: number): Vec3 {
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step, z: Math.round(p.z / step) * step };
}

/** Entity bits (match ENTITY_BIT in the occupancy engine). */
const HUMAN = 1;
const ROBOT = 2;
const FINGER_REGION_MM = 58;
const ROBOT_REGION_MM = 42;
/** Region centres are snapped to the 2 mm grid, which can move them by up to √3 mm: grow the extra spheres to compensate. */
const SNAP_MARGIN_MM = 2;

/**
 * A 2 mm region around a tip, plus one region for every segment sphere the tip region does not already
 * contain — so a finger longer than the tip region is fine along its whole length, not only near the tip.
 */
function tipRegions(tip: Vec3, radius: number, spheres: readonly FocusSphere[] | undefined, reason: string, entityBit: number): RefineRegion[] {
  const out: RefineRegion[] = [{ center: tip, radius, level: 2, reason, entityBit }];
  for (const s of spheres ?? []) {
    const reach = Math.hypot(s.center.x - tip.x, s.center.y - tip.y, s.center.z - tip.z) + s.radius + SNAP_MARGIN_MM;
    if (reach > radius) out.push({ center: s.center, radius: s.radius + SNAP_MARGIN_MM, level: 2, reason, entityBit });
  }
  return out;
}

function buildModeRegions(mode: ResolutionMode, latch: AdaptiveLatch, ctx: RegionContext): RefineRegion[] {
  const r: RefineRegion[] = [];
  const { fingertip: tip, robotPoint: rp } = ctx;
  // 10 mm comes from the whole-body base level (see baseLevelFor); regions only add 2 mm and finer.
  // A moving robot is held at 50 mm; within 200 mm its surface near the hand is resolved at 10 mm.
  if (mode !== 'adaptive' || latch.medium) r.push({ center: rp, radius: 85, level: 1, reason: mode === 'adaptive' ? 'Hand within 200 mm' : 'Interaction zone' });
  // 2 mm regions cover a whole finger, not just its tip (see tipRegions).
  if (mode === 'fine') {
    r.push(...tipRegions(tip, FINGER_REGION_MM, ctx.fingerSpheres, 'Fine (manual)', HUMAN), { center: rp, radius: ROBOT_REGION_MM, level: 2, reason: 'Fine (manual)', entityBit: ROBOT });
  } else if (mode === 'adaptive') {
    // The tracked fingertip is resolved at 2 mm whenever it is selected (the default) or within 30 mm.
    if (ctx.fingertipSelected || latch.fine) r.push(...tipRegions(tip, FINGER_REGION_MM, ctx.fingerSpheres, ctx.fingertipSelected ? 'Fingertip selected' : 'Hand within 30 mm', HUMAN));
    // The robot's side is refined around its reaching digit for the whole reach, or around the closest point within 30 mm.
    if (ctx.robotTip) r.push(...tipRegions(ctx.robotTip, ROBOT_REGION_MM, ctx.robotSpheres, 'Robot reaching', ROBOT));
    else if (latch.fine) r.push({ center: rp, radius: 24, level: 2, reason: 'Hand within 30 mm', entityBit: ROBOT });
  }
  return r;
}

/**
 * Minimum level of every surface cell in a mode. Coarse keeps 50 mm; every other mode resolves the
 * whole of both bodies at 10 mm, with regions (proximity, selection, camera zoom) refining further.
 */
export function baseLevelFor(mode: ResolutionMode): Level {
  return mode === 'coarse' ? 0 : 1;
}

/** Highest level demanded by any region overlapping the cell's box (allocation-free; runs per cell). */
export function targetLevelForCell(idx: GridIndex, level: Level, regions: readonly RefineRegion[], entityMask = 3): Level {
  if (regions.length === 0) return 0;
  const w = LEVEL_RESOLUTION_MM[level];
  const x0 = idx.i * w, y0 = idx.j * w, z0 = idx.k * w;
  let best: Level = 0;
  for (let n = 0; n < regions.length; n++) {
    const reg = regions[n];
    if (reg.level <= best) continue;
    if (reg.entityBit !== undefined && !(reg.entityBit & entityMask)) continue;
    const c = reg.center;
    const dx = c.x < x0 ? x0 - c.x : c.x > x0 + w ? c.x - x0 - w : 0;
    const dy = c.y < y0 ? y0 - c.y : c.y > y0 + w ? c.y - y0 - w : 0;
    const dz = c.z < z0 ? z0 - c.z : c.z > z0 + w ? c.z - z0 - w : 0;
    if (dx * dx + dy * dy + dz * dz <= reg.radius * reg.radius) best = reg.level;
  }
  return best;
}

/**
 * Camera-zoom refinement: the closer the camera is to its orbit target, the finer the cells there —
 * down to 0.016 mm (16 µm), like inspecting a needle tip. Thresholds keep cells roughly 10 px on screen. Enter / exit distances (mm) give hysteresis.
 */
export const ZOOM_LEVELS: readonly { level: Level; enterMm: number; exitMm: number; radiusMm: number }[] = [
  { level: 1, enterMm: 1100, exitMm: 1400, radiusMm: 150 },
  { level: 2, enterMm: 400, exitMm: 520, radiusMm: 45 },
  { level: 3, enterMm: 110, exitMm: 145, radiusMm: 11 },
  { level: 4, enterMm: 30, exitMm: 40, radiusMm: 2.4 },
  { level: 5, enterMm: 8, exitMm: 11, radiusMm: 0.45 },
];

export function stepZoomLevel(prev: Level, cameraDistanceMm: number): Level {
  let next: Level = 0;
  for (const z of ZOOM_LEVELS) {
    const threshold = z.level <= prev ? z.exitMm : z.enterMm;
    if (cameraDistanceMm < threshold) next = z.level;
  }
  return next;
}

export function zoomRegion(center: Vec3, level: Level): RefineRegion {
  const spec = ZOOM_LEVELS.find((z) => z.level === level) ?? ZOOM_LEVELS[0];
  return { center, radius: spec.radiusMm, level, reason: 'Camera zoom' };
}
