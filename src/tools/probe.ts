import type { Level, Vec3 } from '../spatial/types';
import type { Part } from '../geometry/primitives';
import { sdf } from '../geometry/primitives';
import { halfDiagonal, keyToId, resolutionOf, unpackKey } from '../grid/hierarchy';
import { materialFill } from '../occupancy/fill';
import { isAirFiltered } from '../occupancy/airFilter';
import { ENTITY_BIT } from '../occupancy/occupancyEngine';
import type { ActiveCell } from '../occupancy/occupancyEngine';
import type { FrameView } from '../simulation/engine';
import { interactingHumanParts } from '../temporal/proximity';

export interface ProbeReadout {
  /** Spaxel id of the probed cell, or null when the probe is on a bare surface point. */
  readonly id: string | null;
  readonly level: Level;
  readonly resolutionMm: number;
  readonly point: Vec3;
  readonly state: 'Occupied' | 'Partial' | 'Free';
  readonly fill: number;
  readonly owner: string;
  readonly otherLabel: 'to robot' | 'to hand';
  readonly otherDistance: number;
}

export interface CellPick {
  readonly key: number;
  /** Distance along the ray to the entry point, mm. */
  readonly t: number;
  readonly point: Vec3;
  /** Outward normal of the face the ray enters through. */
  readonly normal: Vec3;
}

const AXES = ['x', 'y', 'z'] as const;

/**
 * Nearest cell hit by a ray, by one slab test per cell. This replaces mesh raycasting for hover:
 * a few arithmetic operations per cell instead of a matrix and twelve triangles per instance.
 */
export function pickCell<C extends { readonly key: number; readonly level: Level }>(
  cells: Iterable<C>, origin: Vec3, dir: Vec3, accept?: (cell: C) => boolean,
): CellPick | null {
  let bestT = Infinity, bestKey = -1, bestAxis = 0;
  for (const cell of cells) {
    const u = unpackKey(cell.key);
    const r = resolutionOf(cell.level);
    const idx = [u.i, u.j, u.k];
    let tNear = -Infinity, tFar = Infinity, axis = 0, miss = false;
    for (let a = 0; a < 3 && !miss; a++) {
      const o = origin[AXES[a]], d = dir[AXES[a]];
      const lo = idx[a] * r, hi = lo + r;
      if (d === 0) { miss = o < lo || o > hi; continue; }
      const t1 = (lo - o) / d, t2 = (hi - o) / d;
      const enter = Math.min(t1, t2);
      if (enter > tNear) { tNear = enter; axis = a; }
      tFar = Math.min(tFar, Math.max(t1, t2));
      miss = tNear > tFar;
    }
    if (miss || tFar < 0 || tNear < 0 || tNear >= bestT) continue;
    if (accept && !accept(cell)) continue;
    bestT = tNear; bestKey = cell.key; bestAxis = axis;
  }
  if (bestKey < 0) return null;
  const sign = dir[AXES[bestAxis]] > 0 ? -1 : 1;
  return {
    key: bestKey,
    t: bestT,
    point: { x: origin.x + dir.x * bestT, y: origin.y + dir.y * bestT, z: origin.z + dir.z * bestT },
    normal: { x: bestAxis === 0 ? sign : 0, y: bestAxis === 1 ? sign : 0, z: bestAxis === 2 ? sign : 0 },
  };
}

export interface CellFilter {
  readonly showInterior: boolean;
  readonly showRobotCells: boolean;
  readonly showBodyCells: boolean;
  readonly airFilter: number;
  readonly isolateLevel: Level | null;
  /** Solid (spaxels) view keeps interior cells so the volume stays closed behind filtered surface cells. */
  readonly solid: boolean;
}

/** Whether a cell is drawn under the current layer settings. Shared by the renderer and the probe. */
export function isCellShown(cell: ActiveCell, cells: ReadonlyMap<number, ActiveCell>, parts: readonly Part[], f: CellFilter): boolean {
  const part = parts[cell.partIndex];
  if (!part) return false;
  if (f.isolateLevel !== null && cell.level !== f.isolateLevel) return false;
  // Interior cells are hidden behind surface cells; draw them only on request, or in the solid view when the
  // air filter can strip the surface cells in front of them.
  // …and always for 2 mm and finer cells in the solid view: where a fine region ends, its inside would otherwise show as a hole.
  if (cell.sdf <= -halfDiagonal(cell.level) && !f.showInterior && !(f.solid && (f.airFilter > 0 || cell.level >= 2))) return false;
  const isRobot = !(cell.entityMask & ENTITY_BIT.human);
  if (isRobot && !f.showRobotCells) return false;
  if (!isRobot && part.group === 'body' && !f.showBodyCells) return false;
  return !isAirFiltered(cells, cell, f.airFilter, parts);
}

const OCCUPIED_FILL = 0.5;

function nearestSurface(parts: readonly Part[], p: Vec3): number {
  let best = Infinity;
  for (const part of parts) best = Math.min(best, sdf(part.shape, p));
  return Math.max(0, best);
}

/** Everything the probe needle shows for the cell (or surface point) under the cursor, from live state only. */
export function probeReadout(view: Pick<FrameView, 'cells' | 'parts' | 'human' | 'robot'>, key: number | null, point: Vec3): ProbeReadout {
  const cell = key !== null ? view.cells.get(key) : undefined;
  const level: Level = key !== null ? unpackKey(key).level : 0;
  const part = cell ? view.parts[cell.partIndex] : undefined;
  const fill = cell ? materialFill(cell, view.parts) : 0;
  const isRobot = part?.entityId === 'robot';
  return {
    id: key !== null ? keyToId(key) : null,
    level,
    resolutionMm: resolutionOf(level),
    point,
    state: !cell ? 'Free' : fill >= OCCUPIED_FILL ? 'Occupied' : 'Partial',
    fill,
    owner: part ? `${isRobot ? 'Robot' : 'Human'} · ${part.name}` : '—',
    otherLabel: isRobot ? 'to hand' : 'to robot',
    otherDistance: isRobot ? nearestSurface(interactingHumanParts(view.human.parts), point) : nearestSurface(view.robot.parts, point),
  };
}
