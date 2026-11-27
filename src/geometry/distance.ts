import type { Vec3 } from '../spatial/types';
import { aabbDistance, closestPointOnShape, sdfXYZ, shapeAabb } from './primitives';
import type { CapsuleShape, Part, Shape } from './primitives';
import { addScaled, clamp, distance, lerp, normalize, sub } from './vec';

/** Continuous-geometry distance queries. Never uses spaxel cell centres. */

export interface SegmentClosest {
  readonly s: number;
  readonly t: number;
  readonly c1: Vec3;
  readonly c2: Vec3;
  readonly dist: number;
}

/** Closest points between segments p1q1 and p2q2 (Ericson, Real-Time Collision Detection §5.1.9). */
export function closestSegmentSegment(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): SegmentClosest {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = d1.x * d1.x + d1.y * d1.y + d1.z * d1.z;
  const e = d2.x * d2.x + d2.y * d2.y + d2.z * d2.z;
  const f = d2.x * r.x + d2.y * r.y + d2.z * r.z;
  const EPS = 1e-12;
  let s: number;
  let t: number;
  if (a <= EPS && e <= EPS) {
    s = 0; t = 0;
  } else if (a <= EPS) {
    s = 0; t = clamp(f / e, 0, 1);
  } else {
    const c = d1.x * r.x + d1.y * r.y + d1.z * r.z;
    if (e <= EPS) {
      t = 0; s = clamp(-c / a, 0, 1);
    } else {
      const b = d1.x * d2.x + d1.y * d2.y + d1.z * d2.z;
      const denom = a * e - b * b;
      s = denom > EPS ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = addScaled(p1, d1, s);
  const c2 = addScaled(p2, d2, t);
  return { s, t, c1, c2, dist: distance(c1, c2) };
}

export interface ShapeDistance {
  /** Surface-to-surface distance in mm; negative means interpenetration depth (approximate). */
  readonly distance: number;
  readonly pointA: Vec3;
  readonly pointB: Vec3;
}

function capsuleCapsule(A: CapsuleShape, B: CapsuleShape): ShapeDistance {
  const r = closestSegmentSegment(A.a, A.b, B.a, B.b);
  const dir = r.dist > 1e-9 ? normalize(sub(r.c2, r.c1)) : { x: 1, y: 0, z: 0 };
  return {
    distance: r.dist - A.radius - B.radius,
    pointA: addScaled(r.c1, dir, A.radius),
    pointB: addScaled(r.c2, dir, -B.radius),
  };
}

const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** Capsule vs convex shape: the SDF of a convex set is convex along the segment, so golden-section search is exact to tolerance. */
function capsuleConvex(A: CapsuleShape, B: Shape): ShapeDistance {
  const f = (t: number): number => {
    const p = lerp(A.a, A.b, t);
    return sdfXYZ(B, p.x, p.y, p.z);
  };
  let lo = 0;
  let hi = 1;
  let x1 = hi - GOLDEN * (hi - lo);
  let x2 = lo + GOLDEN * (hi - lo);
  let f1 = f(x1);
  let f2 = f(x2);
  for (let it = 0; it < 48; it++) {
    if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - GOLDEN * (hi - lo); f1 = f(x1); }
    else { lo = x1; x1 = x2; f1 = f2; x2 = lo + GOLDEN * (hi - lo); f2 = f(x2); }
  }
  // Endpoints may be optimal; compare explicitly.
  let bestT = (lo + hi) / 2;
  let best = f(bestT);
  for (const t of [0, 1]) { const v = f(t); if (v < best) { best = v; bestT = t; } }
  const axisPoint = lerp(A.a, A.b, bestT);
  const pointB = closestPointOnShape(B, axisPoint);
  const dir = normalize(sub(pointB, axisPoint));
  return { distance: best - A.radius, pointA: addScaled(axisPoint, dir, A.radius), pointB };
}

/** Box vs box via alternating projections between convex sets (converges for disjoint sets). */
function convexConvex(A: Shape, B: Shape): ShapeDistance {
  let pB = closestPointOnShape(B, A.kind === 'box' ? A.center : A.a);
  let pA = closestPointOnShape(A, pB);
  for (let it = 0; it < 64; it++) {
    const nB = closestPointOnShape(B, pA);
    const nA = closestPointOnShape(A, nB);
    const moved = distance(nA, pA) + distance(nB, pB);
    pA = nA; pB = nB;
    if (moved < 1e-6) break;
  }
  const d = distance(pA, pB);
  const inside = sdfXYZ(B, pA.x, pA.y, pA.z) < 0;
  return { distance: inside ? -d : d, pointA: pA, pointB: pB };
}

export function shapeDistance(A: Shape, B: Shape): ShapeDistance {
  if (A.kind === 'capsule' && B.kind === 'capsule') return capsuleCapsule(A, B);
  if (A.kind === 'capsule') return capsuleConvex(A, B);
  if (B.kind === 'capsule') {
    const r = capsuleConvex(B, A);
    return { distance: r.distance, pointA: r.pointB, pointB: r.pointA };
  }
  return convexConvex(A, B);
}

export interface PartDistance extends ShapeDistance {
  readonly partA: Part;
  readonly partB: Part;
}

/** Minimum surface distance between two part sets, pruned with AABB lower bounds. */
export function minPartDistance(as: readonly Part[], bs: readonly Part[]): PartDistance | null {
  const bBoxes = bs.map((p) => shapeAabb(p.shape));
  let best: PartDistance | null = null;
  for (const pa of as) {
    const boxA = shapeAabb(pa.shape);
    for (let n = 0; n < bs.length; n++) {
      const bound = aabbDistance(boxA, bBoxes[n]);
      if (best && bound > best.distance) continue;
      const r = shapeDistance(pa.shape, bs[n].shape);
      if (!best || r.distance < best.distance) best = { ...r, partA: pa, partB: bs[n] };
    }
  }
  return best;
}
