import type { Level, Vec3 } from '../spatial/types';
import { halfDiagonal, packKey, packKeyOrNull, resolutionOf, unpackKey, worldToIndex } from '../grid/hierarchy';
import { BRANCHING, LEVELS_DESC, MAX_LEVEL } from '../spatial/units';
import { MIN_FILL, planeFill } from './fill';
export { MIN_FILL } from './fill';
import { targetLevelForCell } from '../grid/adaptive';
import type { RefineRegion } from '../grid/adaptive';
import type { Part } from '../geometry/primitives';
import { isCellOccupied, shapeHash, voxelizeShape } from './voxelizer';
import type { VoxelResult } from './voxelizer';


export const ENTITY_BIT = { human: 1, robot: 2 } as const;

/** A leaf of the active hierarchy — the representation actually in use for that region of space. */
export interface ActiveCell {
  readonly key: number;
  readonly level: Level;
  /** Index into the snapshot's parts array of the part whose surface is closest to the cell centre. */
  readonly partIndex: number;
  readonly sdf: number;
  readonly entityMask: number;
  /**
   * Fast estimate of the fraction of the cell occupied by material (0 = air, 1 = solid), from the surface
   * linearised at the cell centre. Accurate at 2 mm and finer; use `materialFill` for a measured value on coarse cells.
   */
  readonly fill: number;
  /** Indices of the parts that reach into this cell. */
  readonly cand: readonly number[];
}

export interface OccupancySnapshot {
  readonly cells: ReadonlyMap<number, ActiveCell>;
  /** Refined (inactive) parents → keys of their occupied children. Parents never appear in `cells`. */
  readonly refined: ReadonlyMap<number, readonly number[]>;
  readonly parts: readonly Part[];
  readonly counts: readonly number[];
  /** Cells that changed relative to this engine's previous compute. */
  readonly diff: OccupancyDiff;
}

export interface OccupancyDiff {
  readonly entered: ActiveCell[];
  readonly updated: ActiveCell[];
  readonly exited: number[];
}

interface ResolveContext {
  readonly parts: readonly Part[];
  readonly regions: readonly RefineRegion[];
  readonly baseLevel: Level;
  readonly cells: ActiveCell[];
  readonly refined: [number, number[]][];
}

/** Everything resolved beneath one level-0 cell, kept until its parts or refinement regions change. */
interface Subtree {
  readonly cand: readonly number[];
  readonly sig: string;
  readonly cells: readonly ActiveCell[];
  readonly refined: readonly [number, number[]][];
}

/**
 * Sparse hierarchical occupancy, updated incrementally. The engine keeps its cell map between calls
 * and re-resolves only the level-0 subtrees whose parts moved or whose refinement regions changed,
 * so a fine base level over both whole bodies costs nothing per frame for the static parts.
 * Only boundary cells are subdivided (fully interior cells are homogeneous and stay coarse), and a
 * refined parent is replaced by its occupied children (no duplicate occupancy).
 * NOTE: the returned `cells` / `refined` maps are live and are mutated by the next compute().
 */
export class OccupancyEngine {
  private readonly cache = new Map<string, { hash: string; result: VoxelResult }>();
  private readonly subtrees = new Map<number, Subtree>();
  private readonly idxScratch = { i: 0, j: 0, k: 0 };
  private idx(i: number, j: number, k: number): { i: number; j: number; k: number } {
    const s = this.idxScratch;
    s.i = i; s.j = j; s.k = k;
    return s;
  }
  private readonly cells = new Map<number, ActiveCell>();
  private readonly refined = new Map<number, number[]>();
  private readonly counts = [0, 0, 0, 0, 0, 0];
  private dirty = new Set<number>();
  private lastPartsLength = -1;

  voxelizePart(part: Part, pIdx = -1): VoxelResult {
    const hash = shapeHash(part.shape);
    const hit = this.cache.get(part.id);
    if (hit && hit.hash === hash) return hit.result;
    const result = voxelizeShape(part.shape, 0);
    this.cache.set(part.id, { hash, result });
    if (pIdx >= 0) this.dirty.add(pIdx);
    return result;
  }

  /**
   * @param baseLevel minimum level for every boundary cell (e.g. 1 = whole bodies at 10 mm).
   * @param isCoarsePart parts that are moving too fast to resolve at the base level this frame.
   */
  compute(parts: readonly Part[], regions: readonly RefineRegion[], baseLevel: Level = 0, isCoarsePart?: (partIndex: number) => boolean): OccupancySnapshot {
    const l0 = new Map<number, number[]>();
    this.dirty.clear();
    if (parts.length !== this.lastPartsLength) this.clearCache();
    this.lastPartsLength = parts.length;
    parts.forEach((part, pIdx) => {
      const { keys } = this.voxelizePart(part, pIdx);
      for (let n = 0; n < keys.length; n++) {
        const e = l0.get(keys[n]);
        if (e) e.push(pIdx);
        else l0.set(keys[n], [pIdx]);
      }
    });
    const diff: OccupancyDiff = { entered: [], updated: [], exited: [] };
    for (const [key, cand] of l0) {
      const u = unpackKey(key);
      // Blocks touched only by parts flagged coarse (e.g. a robot that is walking) keep 50 mm unless a region refines them.
      const base: Level = isCoarsePart && cand.every(isCoarsePart) ? 0 : baseLevel;
      const sig = regionSignature(u.i, u.j, u.k, regions, base);
      const old = this.subtrees.get(key);
      if (old && old.sig === sig && sameCandidates(old.cand, cand) && !cand.some((p) => this.dirty.has(p))) continue;
      const ctx: ResolveContext = { parts, regions, baseLevel: base, cells: [], refined: [] };
      this.resolve(ctx, key, 0, u.i, u.j, u.k, cand);
      this.swapSubtree(key, old, { cand, sig, cells: ctx.cells, refined: ctx.refined }, diff);
    }
    for (const [key, old] of this.subtrees) {
      if (!l0.has(key)) this.swapSubtree(key, old, null, diff);
    }
    return { cells: this.cells, refined: this.refined, parts, counts: this.counts.slice(), diff };
  }

  private swapSubtree(key: number, old: Subtree | undefined, next: Subtree | null, diff: OccupancyDiff): void {
    let previous: Map<number, ActiveCell> | null = null;
    if (old) {
      previous = new Map();
      for (const c of old.cells) {
        previous.set(c.key, c);
        this.cells.delete(c.key);
        this.counts[c.level]--;
      }
      for (const [rk] of old.refined) this.refined.delete(rk);
    }
    if (next) {
      for (const c of next.cells) {
        this.cells.set(c.key, c);
        this.counts[c.level]++;
        const p = previous?.get(c.key);
        if (!p) diff.entered.push(c);
        else {
          if (p.partIndex !== c.partIndex || p.entityMask !== c.entityMask || p.sdf !== c.sdf || p.fill !== c.fill) diff.updated.push(c);
          previous!.delete(c.key);
        }
      }
      for (const [rk, kids] of next.refined) this.refined.set(rk, kids);
      this.subtrees.set(key, next);
    } else {
      this.subtrees.delete(key);
    }
    if (previous) for (const k of previous.keys()) diff.exited.push(k);
  }

  private resolve(ctx: ResolveContext, key: number, level: Level, i: number, j: number, k: number, candidates: readonly number[]): void {
    const { parts } = ctx;
    const hd = halfDiagonal(level);
    let best = Infinity, bestPart = candidates[0], mask = 0;
    for (const p of candidates) {
      const d = isCellOccupied(parts[p].shape, level, i, j, k);
      if (d <= hd) mask |= ENTITY_BIT[parts[p].entityId];
      if (d < best) { best = d; bestPart = p; }
    }
    // A cell entirely inside a shape is homogeneous: refining it adds no information (adaptive octree rule).
    const homogeneous = best <= -hd;
    let target = level < MAX_LEVEL && !homogeneous ? Math.max(ctx.baseLevel, targetLevelForCell(this.idx(i, j, k), level, ctx.regions, mask || candidateMask(candidates, parts))) : level;
    // The finest levels only address a limited volume around the origin; outside it the cell stays at this level.
    if (target > level && (packKeyOrNull((level + 1) as Level, i * BRANCHING, j * BRANCHING, k * BRANCHING) === null ||
        packKeyOrNull((level + 1) as Level, i * BRANCHING + BRANCHING - 1, j * BRANCHING + BRANCHING - 1, k * BRANCHING + BRANCHING - 1) === null)) target = level;
    if (target <= level) {
      const fill = best <= -hd ? 1 : best >= hd ? 0 : planeFill(candidates, parts, level, i, j, k, best);
      // The half-diagonal test is only a conservative bound for descending the hierarchy.
      // A leaf is occupied only if material actually enters the cube.
      if (fill < MIN_FILL) return;
      ctx.cells.push({ key, level, partIndex: bestPart, sdf: best, entityMask: mask, fill, cand: candidates });
      return;
    }
    const childLevel = (level + 1) as Level;
    const chd = halfDiagonal(childLevel);
    const kids: number[] = [];
    const bi = i * BRANCHING, bj = j * BRANCHING, bk = k * BRANCHING;
    const occ: number[] = [];
    for (let a = 0; a < BRANCHING; a++)
      for (let b = 0; b < BRANCHING; b++)
        for (let c = 0; c < BRANCHING; c++) {
          occ.length = 0;
          const ci = bi + a, cj = bj + b, ck = bk + c;
          for (const p of candidates) {
            if (isCellOccupied(parts[p].shape, childLevel, ci, cj, ck) <= chd) occ.push(p);
          }
          if (occ.length === 0) continue;
          const childKey = packKey(childLevel, ci, cj, ck);
          kids.push(childKey);
          this.resolve(ctx, childKey, childLevel, ci, cj, ck, occ.slice());
        }
    ctx.refined.push([key, kids]);
  }

  clearCache(): void {
    this.cache.clear();
    this.subtrees.clear();
    this.cells.clear();
    this.refined.clear();
    this.counts.fill(0);
  }
}

/** Identity of everything that decides how one level-0 cell is refined. */
function regionSignature(i: number, j: number, k: number, regions: readonly RefineRegion[], baseLevel: Level): string {
  let sig = String(baseLevel);
  const r0 = resolutionOf(0);
  const x0 = i * r0, y0 = j * r0, z0 = k * r0;
  for (const reg of regions) {
    const c = reg.center;
    const dx = Math.max(x0 - c.x, 0, c.x - x0 - r0);
    const dy = Math.max(y0 - c.y, 0, c.y - y0 - r0);
    const dz = Math.max(z0 - c.z, 0, c.z - z0 - r0);
    if (dx * dx + dy * dy + dz * dz <= reg.radius * reg.radius) sig += `|${c.x},${c.y},${c.z},${reg.radius},${reg.level},${reg.entityBit ?? 0}`;
  }
  return sig;
}

/** Entities of all parts reaching into a cell's neighbourhood (used when none of them is close enough to occupy it). */
function candidateMask(candidates: readonly number[], parts: readonly Part[]): number {
  let m = 0;
  for (const p of candidates) m |= ENTITY_BIT[parts[p].entityId];
  return m;
}

function sameCandidates(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return false;
  return true;
}

/** Finds the active leaf containing a world point, searching finest → coarsest. */
export function findActiveCellAt(snapshot: OccupancySnapshot, p: Vec3): ActiveCell | null {
  for (const level of LEVELS_DESC) {
    const idx = worldToIndex(p, level);
    const key = packKeyOrNull(level, idx.i, idx.j, idx.k);
    const cell = key === null ? undefined : snapshot.cells.get(key);
    if (cell) return cell;
  }
  return null;
}

/** Deepest level at which the point's containing cell exists in the hierarchy (active or refined). */
export function activeLevelAt(snapshot: OccupancySnapshot, p: Vec3): Level {
  for (const level of LEVELS_DESC) {
    if (level === 0) break;
    const idx = worldToIndex(p, level);
    const k = packKeyOrNull(level, idx.i, idx.j, idx.k);
    if (k !== null && (snapshot.cells.has(k) || snapshot.refined.has(k))) return level;
  }
  return 0;
}
