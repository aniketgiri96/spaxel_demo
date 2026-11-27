/**
 * Environment cells: the scanned room turned into 50 mm spaxels. The room is static, so it is voxelized
 * once and kept as a set of integer cell keys, separate from the per-frame human / robot occupancy.
 */

export const ENV_CELL_MM = 50;
const SPAN = 4096;
const OFFSET = SPAN / 2;

/** Packs a 50 mm cell index (each axis within ±2048 cells = ±102 m) into one number. */
export function envKey(i: number, j: number, k: number): number {
  return ((i + OFFSET) * SPAN + (j + OFFSET)) * SPAN + (k + OFFSET);
}

export function envIndex(key: number): { i: number; j: number; k: number } {
  const k = key % SPAN;
  const rest = (key - k) / SPAN;
  const j = rest % SPAN;
  return { i: (rest - j) / SPAN - OFFSET, j: j - OFFSET, k: k - OFFSET };
}

/**
 * Surface-voxelizes a triangle mesh: every 50 mm cell a triangle passes through is added to `out`.
 * Each triangle is sampled on a barycentric grid finer than half a cell, so no crossed cell is skipped.
 * @param positions vertex positions (x, y, z …) in mesh units
 * @param index triangle indices, or null for non-indexed geometry
 * @param m column-major 4×4 matrix taking mesh units to world millimetres
 */
export function voxelizeTriangles(positions: ArrayLike<number>, index: ArrayLike<number> | null, m: ArrayLike<number>, out: Set<number>): void {
  const triCount = (index ? index.length : positions.length / 3) / 3;
  const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const step = ENV_CELL_MM * 0.45;
  for (let t = 0; t < triCount; t++) {
    for (let c = 0; c < 3; c++) {
      const v = (index ? index[t * 3 + c] : t * 3 + c) * 3;
      const x = positions[v], y = positions[v + 1], z = positions[v + 2];
      p[c * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      p[c * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      p[c * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    const e1 = Math.hypot(p[3] - p[0], p[4] - p[1], p[5] - p[2]);
    const e2 = Math.hypot(p[6] - p[0], p[7] - p[1], p[8] - p[2]);
    const e3 = Math.hypot(p[6] - p[3], p[7] - p[4], p[8] - p[5]);
    const n = Math.max(1, Math.ceil(Math.max(e1, e2, e3) / step));
    for (let a = 0; a <= n; a++) {
      for (let b = 0; b <= n - a; b++) {
        const u = a / n, w = b / n, r = 1 - u - w;
        out.add(envKey(
          Math.floor((p[0] * r + p[3] * u + p[6] * w) / ENV_CELL_MM),
          Math.floor((p[1] * r + p[4] * u + p[7] * w) / ENV_CELL_MM),
          Math.floor((p[2] * r + p[5] * u + p[8] * w) / ENV_CELL_MM),
        ));
      }
    }
  }
}
