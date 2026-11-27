import type { Level } from '../spatial/types';
import { halfDiagonal, packKey, resolutionOf } from '../grid/hierarchy';
import { sdfXYZ, shapeAabb } from '../geometry/primitives';
import type { Shape } from '../geometry/primitives';
import { MIN_FILL, cubeFillFraction } from './fill';

/**
 * Converts continuous geometry to occupied cells. A cell is occupied when the shape surface
 * intersects or contains it, tested conservatively as sdf(centre) ≤ half-diagonal.
 * Because SDFs are 1-Lipschitz, an occupied child always lies inside an occupied parent.
 */
export interface VoxelResult {
  readonly keys: Float64Array;
  readonly sdf: Float32Array;
}

export function isCellOccupied(shape: Shape, level: Level, i: number, j: number, k: number): number {
  const r = resolutionOf(level);
  return sdfXYZ(shape, (i + 0.5) * r, (j + 0.5) * r, (k + 0.5) * r);
}

export function voxelizeShape(shape: Shape, level: Level): VoxelResult {
  const r = resolutionOf(level);
  const hd = halfDiagonal(level);
  const bb = shapeAabb(shape);
  const i0 = Math.floor(bb.min.x / r), i1 = Math.floor(bb.max.x / r);
  const j0 = Math.floor(bb.min.y / r), j1 = Math.floor(bb.max.y / r);
  const k0 = Math.floor(bb.min.z / r), k1 = Math.floor(bb.max.z / r);
  const keys: number[] = [];
  const dists: number[] = [];
  for (let i = i0; i <= i1; i++) {
    const cx = (i + 0.5) * r;
    for (let j = j0; j <= j1; j++) {
      const cy = (j + 0.5) * r;
      for (let k = k0; k <= k1; k++) {
        const d = sdfXYZ(shape, cx, cy, (k + 0.5) * r);
        if (d <= hd) {
          keys.push(packKey(level, i, j, k));
          dists.push(d);
        }
      }
    }
  }
  return { keys: Float64Array.from(keys), sdf: Float32Array.from(dists) };
}

/** Stable hash of shape parameters (0.001 mm precision) for cache keys. */
export function shapeHash(s: Shape): string {
  const q = (n: number) => Math.round(n * 1000);
  if (s.kind === 'capsule') return `c${q(s.a.x)},${q(s.a.y)},${q(s.a.z)},${q(s.b.x)},${q(s.b.y)},${q(s.b.z)},${q(s.radius)}`;
  const a = s.axes;
  return `b${q(s.center.x)},${q(s.center.y)},${q(s.center.z)},${q(s.half.x)},${q(s.half.y)},${q(s.half.z)},${q(s.round)},` +
    `${q(a[0].x)},${q(a[0].y)},${q(a[0].z)},${q(a[1].x)},${q(a[1].y)},${q(a[1].z)}`;
}

/**
 * Visits the surface cells of one shape at a level: the cells its surface passes through, with the same
 * occupancy rule as the engine (material must actually enter the cube). Interior and empty cells are skipped
 * in runs using the SDF as a distance bound, so the cost follows the surface area, not the bounding volume.
 * Used to resolve a moving body at full resolution every frame without rebuilding the cell hierarchy.
 */
export function forEachShellCell(shape: Shape, level: Level, visit: (i: number, j: number, k: number, sdf: number) => void): void {
  const r = resolutionOf(level);
  const hd = halfDiagonal(level);
  const bb = shapeAabb(shape);
  const i0 = Math.floor(bb.min.x / r), i1 = Math.floor(bb.max.x / r);
  const j0 = Math.floor(bb.min.y / r), j1 = Math.floor(bb.max.y / r);
  const k0 = Math.floor(bb.min.z / r), k1 = Math.floor(bb.max.z / r);
  const h = r * 0.25;
  for (let i = i0; i <= i1; i++) {
    const cx = (i + 0.5) * r;
    for (let j = j0; j <= j1; j++) {
      const cy = (j + 0.5) * r;
      for (let k = k0; k <= k1; k++) {
        const cz = (k + 0.5) * r;
        const d = sdfXYZ(shape, cx, cy, cz);
        if (d > hd) { k += Math.max(0, Math.floor((d - hd) / r)); continue; }
        if (d < -hd) { k += Math.max(0, Math.floor((-d - hd) / r)); continue; }
        // Between half a cell and the half-diagonal the cube may only be grazed: apply the exact plane-cut rule.
        if (d >= r * 0.5) {
          const fill = cubeFillFraction(
            d,
            sdfXYZ(shape, cx + h, cy, cz) - sdfXYZ(shape, cx - h, cy, cz),
            sdfXYZ(shape, cx, cy + h, cz) - sdfXYZ(shape, cx, cy - h, cz),
            sdfXYZ(shape, cx, cy, cz + h) - sdfXYZ(shape, cx, cy, cz - h),
            r,
          );
          if (fill < MIN_FILL) continue;
        }
        visit(i, j, k, d);
      }
    }
  }
}
