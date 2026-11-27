import type { Level } from '../spatial/types';
import { LEVEL_RESOLUTION_MM } from '../spatial/units';
import { keyCenter } from '../grid/hierarchy';
import { sdfXYZ } from '../geometry/primitives';
import type { Part } from '../geometry/primitives';

/**
 * Exact volume of a cube cut by a plane, used to estimate how much of a boundary spaxel is material.
 * The surface is linearised at the cell centre: sdf(x) ≈ s + n·(x − c). At fine levels curved
 * surfaces are locally planar, so the estimate converges as resolution increases.
 */
const EPS = 1e-3;

/** Cells with less material than this fraction are air, not occupied. */
export const MIN_FILL = 0.002;

/** Volume of {u ∈ [0,1]³ : a·u1 + b·u2 + c·u3 ≤ t} for a, b, c > 0 (inclusion–exclusion over cube corners). */
function unitCubeBelowPlane(a: number, b: number, c: number, t: number): number {
  if (t <= 0) return 0;
  if (t >= a + b + c) return 1;
  let sum = 0;
  for (let v1 = 0; v1 <= 1; v1++)
    for (let v2 = 0; v2 <= 1; v2++)
      for (let v3 = 0; v3 <= 1; v3++) {
        const d = t - a * v1 - b * v2 - c * v3;
        if (d > 0) sum += ((v1 + v2 + v3) % 2 === 0 ? 1 : -1) * d * d * d;
      }
  return Math.min(1, Math.max(0, sum / (6 * a * b * c)));
}

/**
 * @param sdfCenter signed distance at the cell centre (mm, negative inside material)
 * @param gx gy gz  unnormalised SDF gradient (outward normal direction)
 * @param width     cell edge length (mm)
 */
export function cubeFillFraction(sdfCenter: number, gx: number, gy: number, gz: number, width: number): number {
  const len = Math.hypot(gx, gy, gz);
  if (len < 1e-12) return sdfCenter <= 0 ? 1 : 0;
  const a = Math.max(Math.abs(gx) / len, EPS);
  const b = Math.max(Math.abs(gy) / len, EPS);
  const c = Math.max(Math.abs(gz) / len, EPS);
  // Inside where n·(u − ½)·w + s ≤ 0  ⇔  n·u ≤ ½(a+b+c) − s/w  (axis flips make n non-negative).
  return unitCubeBelowPlane(a, b, c, 0.5 * (a + b + c) - sdfCenter / width);
}

/** Sub-cubes per axis used to measure fill at each level (coarse cells need more to follow curvature). */
const FILL_SUBDIVISIONS: readonly number[] = [5, 3, 1, 1, 1, 1];
const scratch = new Float64Array(125);

function unionSdf(cand: readonly number[], parts: readonly Part[], x: number, y: number, z: number): number {
  let m = Infinity;
  for (const p of cand) {
    const d = sdfXYZ(parts[p].shape, x, y, z);
    if (d < m) m = d;
  }
  return m;
}

/** Fast fill: one plane cut using the surface linearised at the cell centre (7 SDF evaluations). */
export function planeFill(cand: readonly number[], parts: readonly Part[], level: Level, i: number, j: number, k: number, sdfCenter: number): number {
  const r = LEVEL_RESOLUTION_MM[level];
  const cx = (i + 0.5) * r, cy = (j + 0.5) * r, cz = (k + 0.5) * r;
  const h = r * 0.25;
  return cubeFillFraction(
    sdfCenter,
    unionSdf(cand, parts, cx + h, cy, cz) - unionSdf(cand, parts, cx - h, cy, cz),
    unionSdf(cand, parts, cx, cy + h, cz) - unionSdf(cand, parts, cx, cy - h, cz),
    unionSdf(cand, parts, cx, cy, cz + h) - unionSdf(cand, parts, cx, cy, cz - h),
    r,
  );
}

/** Measured fill: the cell is split into n³ sub-cubes, each cut by its own locally linearised surface. */
export function sampledFill(cand: readonly number[], parts: readonly Part[], level: Level, i: number, j: number, k: number): number {
  const r = LEVEL_RESOLUTION_MM[level];
  const n = FILL_SUBDIVISIONS[level];
  const sw = r / n;
  const S = scratch;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
    S[(a * n + b) * n + c] = unionSdf(cand, parts, i * r + (a + 0.5) * sw, j * r + (b + 0.5) * sw, k * r + (c + 0.5) * sw);
  }
  const hd = sw * 0.8661;
  // Finite difference along one grid axis (central inside, one-sided ×2 at the faces → same scale).
  const diff = (idx: number, pos: number, stride: number) =>
    pos === 0 ? 2 * (S[idx + stride] - S[idx]) : pos === n - 1 ? 2 * (S[idx] - S[idx - stride]) : S[idx + stride] - S[idx - stride];
  let sum = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
    const idx = (a * n + b) * n + c;
    const s0 = S[idx];
    if (s0 <= -hd) { sum += 1; continue; }
    if (s0 >= hd) continue;
    sum += cubeFillFraction(s0, diff(idx, a, n * n), diff(idx, b, n), diff(idx, c, 1), sw);
  }
  return sum / (n * n * n);
}

interface FillCell {
  readonly key: number;
  readonly level: Level;
  readonly fill: number;
  readonly cand: readonly number[];
}

const measured = new WeakMap<object, number>();

/**
 * Material fill of a cell, measured on demand. Fine cells (2 mm and below) and fully solid / empty
 * cells use the fast estimate; coarse boundary cells are sub-sampled once and remembered per cell.
 */
export function materialFill(cell: FillCell, parts: readonly Part[]): number {
  if (FILL_SUBDIVISIONS[cell.level] === 1 || cell.fill >= 1) return cell.fill;
  const hit = measured.get(cell);
  if (hit !== undefined) return hit;
  const r = LEVEL_RESOLUTION_MM[cell.level];
  const c = keyCenter(cell.key);
  const v = sampledFill(cell.cand, parts, cell.level, Math.floor(c.x / r), Math.floor(c.y / r), Math.floor(c.z / r));
  measured.set(cell, v);
  return v;
}
