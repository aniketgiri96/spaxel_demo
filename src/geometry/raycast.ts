import type { Vec3 } from '../spatial/types';
import { closestPointOnShape, sdfXYZ } from './primitives';
import type { Part } from './primitives';

const HIT_EPS_MM = 0.002;
const MAX_STEPS = 96;

/**
 * Sphere-traces a ray against the analytic parts and returns the distance to the first surface hit
 * (or null). Used to find the exact surface point the viewer is zooming into.
 */
export function raycastParts(parts: readonly Part[], origin: Vec3, dir: Vec3, maxDistanceMm: number): number | null {
  let t = 0;
  for (let step = 0; step < MAX_STEPS && t <= maxDistanceMm; step++) {
    const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t;
    let d = Infinity;
    for (const p of parts) {
      const s = sdfXYZ(p.shape, x, y, z);
      if (s < d) d = s;
    }
    if (d <= HIT_EPS_MM) return t;
    t += d;
  }
  return null;
}

export interface SurfaceFocus {
  readonly point: Vec3;
  /** Distance from the ray origin (the camera) to the focus point, mm. */
  readonly distance: number;
  /** True when the ray actually hits the surface; false when the nearest surface beside the ray was used. */
  readonly hit: boolean;
}

/**
 * The surface point a viewer is looking at: the first hit along the ray, or — if the ray passes
 * beside the bodies — the surface point nearest to the ray's closest approach.
 */
export function focusOnParts(parts: readonly Part[], origin: Vec3, dir: Vec3, maxDistanceMm: number): SurfaceFocus | null {
  if (parts.length === 0) return null;
  let t = 0;
  let bestD = Infinity, bestT = 0, bestPart = parts[0];
  for (let step = 0; step < MAX_STEPS && t <= maxDistanceMm; step++) {
    const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t;
    let d = Infinity;
    let near = parts[0];
    for (const p of parts) {
      const s = sdfXYZ(p.shape, x, y, z);
      if (s < d) { d = s; near = p; }
    }
    if (d < bestD) { bestD = d; bestT = t; bestPart = near; }
    if (d <= HIT_EPS_MM) {
      return { point: { x, y, z }, distance: t, hit: true };
    }
    t += d;
  }
  // Sphere tracing samples the ray unevenly; refine the closest approach to the nearest part by ternary search.
  const along = (tt: number) => sdfXYZ(bestPart.shape, origin.x + dir.x * tt, origin.y + dir.y * tt, origin.z + dir.z * tt);
  let lo = Math.max(0, bestT - bestD - 1), hi = bestT + bestD + 1;
  for (let it = 0; it < 24; it++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (along(m1) < along(m2)) hi = m2;
    else lo = m1;
  }
  bestT = (lo + hi) / 2;
  const onRay = { x: origin.x + dir.x * bestT, y: origin.y + dir.y * bestT, z: origin.z + dir.z * bestT };
  const point = closestPointOnShape(bestPart.shape, onRay);
  return { point, distance: Math.hypot(point.x - origin.x, point.y - origin.y, point.z - origin.z), hit: false };
}
