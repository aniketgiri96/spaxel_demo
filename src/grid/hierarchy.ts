import type { GridIndex, Level, Vec3 } from '../spatial/types';
import { BRANCHING, LEVEL_RESOLUTION_MM } from '../spatial/units';

/**
 * Hierarchical grid aligned to the fixed world origin.
 * Cell (i,j,k) at level L spans [i*r, (i+1)*r) on each axis, r = resolution of L.
 */

/**
 * Key layout: 6 levels × 2^17 (x) × 2^17 (y) × 2^16 (z) = 6·2^50 < 2^53, so a key is one safe integer.
 * At the finest level (0.016 mm) this covers x ±1048 mm, y −100…1997 mm, z ±524 mm — the whole scene.
 */
const X_SPAN = 131072;
const Y_SPAN = 131072;
const Z_SPAN = 65536;
const X_OFFSET = X_SPAN / 2;
const Y_OFFSET = 6250;
const Z_OFFSET = Z_SPAN / 2;

export function resolutionOf(level: Level): number {
  return LEVEL_RESOLUTION_MM[level];
}

export function worldToIndex(p: Vec3, level: Level): GridIndex {
  const r = resolutionOf(level);
  return { i: Math.floor(p.x / r), j: Math.floor(p.y / r), k: Math.floor(p.z / r) };
}

export function indexToCenter(idx: GridIndex, level: Level): Vec3 {
  const r = resolutionOf(level);
  return { x: (idx.i + 0.5) * r, y: (idx.j + 0.5) * r, z: (idx.k + 0.5) * r };
}

export function halfDiagonal(level: Level): number {
  return (resolutionOf(level) * Math.sqrt(3)) / 2;
}

export function parentIndex(idx: GridIndex): GridIndex {
  return {
    i: Math.floor(idx.i / BRANCHING),
    j: Math.floor(idx.j / BRANCHING),
    k: Math.floor(idx.k / BRANCHING),
  };
}

export function childIndices(idx: GridIndex): GridIndex[] {
  const out: GridIndex[] = [];
  for (let a = 0; a < BRANCHING; a++)
    for (let b = 0; b < BRANCHING; b++)
      for (let c = 0; c < BRANCHING; c++)
        out.push({ i: idx.i * BRANCHING + a, j: idx.j * BRANCHING + b, k: idx.k * BRANCHING + c });
  return out;
}

/** Packs (level, i, j, k) into one safe integer. Throws RangeError outside the addressable volume. */
export function packKey(level: Level, i: number, j: number, k: number): number {
  const ii = i + X_OFFSET;
  const jj = j + Y_OFFSET;
  const kk = k + Z_OFFSET;
  if (!(ii >= 0 && jj >= 0 && kk >= 0 && ii < X_SPAN && jj < Y_SPAN && kk < Z_SPAN)) {
    throw new RangeError(`Grid index out of range: L${level} (${i},${j},${k})`);
  }
  return ((level * X_SPAN + ii) * Y_SPAN + jj) * Z_SPAN + kk;
}

/** Like packKey, but returns null outside the addressable volume (for point lookups). */
export function packKeyOrNull(level: Level, i: number, j: number, k: number): number | null {
  const ii = i + X_OFFSET, jj = j + Y_OFFSET, kk = k + Z_OFFSET;
  if (!(ii >= 0 && jj >= 0 && kk >= 0 && ii < X_SPAN && jj < Y_SPAN && kk < Z_SPAN)) return null;
  return ((level * X_SPAN + ii) * Y_SPAN + jj) * Z_SPAN + kk;
}

export interface UnpackedKey {
  readonly level: Level;
  readonly i: number;
  readonly j: number;
  readonly k: number;
}

export function unpackKey(key: number): UnpackedKey {
  const kk = key % Z_SPAN;
  let rest = (key - kk) / Z_SPAN;
  const jj = rest % Y_SPAN;
  rest = (rest - jj) / Y_SPAN;
  const ii = rest % X_SPAN;
  const level = ((rest - ii) / X_SPAN) as Level;
  return { level, i: ii - X_OFFSET, j: jj - Y_OFFSET, k: kk - Z_OFFSET };
}

export function spaxelId(level: Level, idx: GridIndex): string {
  return `L${level}:${idx.i}:${idx.j}:${idx.k}`;
}

export function keyToId(key: number): string {
  const u = unpackKey(key);
  return spaxelId(u.level, u);
}

export function parentKey(key: number): number | null {
  const u = unpackKey(key);
  if (u.level === 0) return null;
  const p = parentIndex(u);
  return packKey((u.level - 1) as Level, p.i, p.j, p.k);
}

export function keyCenter(key: number): Vec3 {
  const u = unpackKey(key);
  return indexToCenter(u, u.level);
}

/** Axis-aligned box of a cell. */
export function cellBounds(idx: GridIndex, level: Level): { min: Vec3; max: Vec3 } {
  const r = resolutionOf(level);
  return {
    min: { x: idx.i * r, y: idx.j * r, z: idx.k * r },
    max: { x: (idx.i + 1) * r, y: (idx.j + 1) * r, z: (idx.k + 1) * r },
  };
}
