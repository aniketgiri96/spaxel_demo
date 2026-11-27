import type { Vec3 } from '../spatial/types';

export interface MeasureResult {
  readonly distance: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
}

/** Straight-line distance and per-axis deltas from a to b, in millimetres. */
export function measureBetween(a: Vec3, b: Vec3): MeasureResult {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  return { distance: Math.hypot(dx, dy, dz), dx, dy, dz };
}

const MM_PER_M = 1000;
const UM_PER_MM = 1000;

/** Formats a length given in millimetres in metres, millimetres or micrometres. */
export function formatLength(mm: number): string {
  const abs = Math.abs(mm);
  if (abs >= MM_PER_M) return `${(mm / MM_PER_M).toFixed(4)} m`;
  if (abs >= 1 || abs === 0) return `${mm.toFixed(2)} mm`;
  const um = mm * UM_PER_MM;
  return `${um.toFixed(Math.abs(um) >= 100 ? 0 : 1)} µm`;
}

/** Signed delta with an explicit sign, for Δx / Δy / Δz readouts. */
export function formatDelta(mm: number): string {
  return `${mm >= 0 ? '+' : '−'}${Math.abs(mm).toFixed(2)}`;
}

const PARALLEL_EPS = 1e-9;

/**
 * Parameter t of the point on the axis (axisOrigin + t·axisDir) closest to a pointer ray.
 * Used to drag the fingertip along a single world axis. Returns null when ray and axis are parallel.
 */
export function closestParamOnAxis(rayOrigin: Vec3, rayDir: Vec3, axisOrigin: Vec3, axisDir: Vec3): number | null {
  const wx = axisOrigin.x - rayOrigin.x, wy = axisOrigin.y - rayOrigin.y, wz = axisOrigin.z - rayOrigin.z;
  const a = axisDir.x * axisDir.x + axisDir.y * axisDir.y + axisDir.z * axisDir.z;
  const b = axisDir.x * rayDir.x + axisDir.y * rayDir.y + axisDir.z * rayDir.z;
  const c = rayDir.x * rayDir.x + rayDir.y * rayDir.y + rayDir.z * rayDir.z;
  const d = axisDir.x * wx + axisDir.y * wy + axisDir.z * wz;
  const e = rayDir.x * wx + rayDir.y * wy + rayDir.z * wz;
  const denom = a * c - b * b;
  if (denom < PARALLEL_EPS) return null;
  return (b * e - c * d) / denom;
}
