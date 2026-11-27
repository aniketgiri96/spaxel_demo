import type { EntityId, Vec3 } from '../spatial/types';
import { clamp, dot, length, sub, v3, addScaled } from './vec';

/**
 * Analytic primitives. They are simultaneously the rendered geometry and the
 * collision / occupancy geometry, so voxelization and distance describe exactly what is drawn.
 * A sphere is a capsule with a === b.
 */
export interface CapsuleShape {
  readonly kind: 'capsule';
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
}

/** Oriented rounded box. `half` includes the rounding radius (matches drei RoundedBox). */
export interface BoxShape {
  readonly kind: 'box';
  readonly center: Vec3;
  readonly half: Vec3;
  readonly axes: readonly [Vec3, Vec3, Vec3];
  readonly round: number;
}

export type Shape = CapsuleShape | BoxShape;

export interface Part {
  readonly id: string;
  readonly name: string;
  readonly entityId: EntityId;
  /** Logical group, e.g. 'body', 'hand', 'finger:index', 'arm', 'robot:forearm-left'. */
  readonly group: string;
  readonly shape: Shape;
  /** What the surface is (drives colour only): skin, clothing, hair… Robot parts leave it unset. */
  readonly surface?: Surface;
}

export type Surface = 'skin' | 'shirt' | 'trousers' | 'shoe' | 'hair' | 'eye';

export interface Aabb {
  readonly min: Vec3;
  readonly max: Vec3;
}

export function capsule(a: Vec3, b: Vec3, radius: number): CapsuleShape {
  return { kind: 'capsule', a, b, radius };
}

export function sphere(center: Vec3, radius: number): CapsuleShape {
  return { kind: 'capsule', a: center, b: center, radius };
}

export function box(center: Vec3, half: Vec3, axes: readonly [Vec3, Vec3, Vec3], round = 0): BoxShape {
  return { kind: 'box', center, half, axes, round: Math.min(round, half.x, half.y, half.z) };
}

export function shapeAabb(s: Shape): Aabb {
  if (s.kind === 'capsule') {
    const r = s.radius;
    return {
      min: v3(Math.min(s.a.x, s.b.x) - r, Math.min(s.a.y, s.b.y) - r, Math.min(s.a.z, s.b.z) - r),
      max: v3(Math.max(s.a.x, s.b.x) + r, Math.max(s.a.y, s.b.y) + r, Math.max(s.a.z, s.b.z) + r),
    };
  }
  const [ax, ay, az] = s.axes;
  const ex = Math.abs(ax.x) * s.half.x + Math.abs(ay.x) * s.half.y + Math.abs(az.x) * s.half.z;
  const ey = Math.abs(ax.y) * s.half.x + Math.abs(ay.y) * s.half.y + Math.abs(az.y) * s.half.z;
  const ez = Math.abs(ax.z) * s.half.x + Math.abs(ay.z) * s.half.y + Math.abs(az.z) * s.half.z;
  return {
    min: v3(s.center.x - ex, s.center.y - ey, s.center.z - ez),
    max: v3(s.center.x + ex, s.center.y + ey, s.center.z + ez),
  };
}

/** Smallest sphere centred on the shape's centre that contains it. */
export function boundingSphere(s: Shape): { center: Vec3; radius: number } {
  if (s.kind === 'capsule') {
    const center = v3((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2, (s.a.z + s.b.z) / 2);
    return { center, radius: Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z) / 2 + s.radius };
  }
  return { center: s.center, radius: Math.hypot(s.half.x, s.half.y, s.half.z) };
}

export function aabbDistance(a: Aabb, b: Aabb): number {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Parameter t∈[0,1] of the point on segment ab closest to p. */
export function segmentParam(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  if (len2 < 1e-12) return 0;
  return clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2, 0, 1);
}

/** Signed distance from point (px,py,pz) to a shape, in mm. Scalars avoid allocation in the voxelizer. */
export function sdfXYZ(s: Shape, px: number, py: number, pz: number): number {
  if (s.kind === 'capsule') {
    const { a, b } = s;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    let t = len2 < 1e-12 ? 0 : ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - (a.x + abx * t), dy = py - (a.y + aby * t), dz = pz - (a.z + abz * t);
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - s.radius;
  }
  const rx = px - s.center.x, ry = py - s.center.y, rz = pz - s.center.z;
  const [ax, ay, az] = s.axes;
  const qx = Math.abs(rx * ax.x + ry * ax.y + rz * ax.z) - (s.half.x - s.round);
  const qy = Math.abs(rx * ay.x + ry * ay.y + rz * ay.z) - (s.half.y - s.round);
  const qz = Math.abs(rx * az.x + ry * az.y + rz * az.z) - (s.half.z - s.round);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return outside + inside - s.round;
}

export function sdf(s: Shape, p: Vec3): number {
  return sdfXYZ(s, p.x, p.y, p.z);
}

/** Closest point on the shape surface to p (for p outside or on the surface). */
export function closestPointOnShape(s: Shape, p: Vec3): Vec3 {
  if (s.kind === 'capsule') {
    const t = segmentParam(p, s.a, s.b);
    const c = addScaled(s.a, sub(s.b, s.a), t);
    const d = sub(p, c);
    const l = length(d);
    if (l < 1e-9) return c;
    return addScaled(c, d, s.radius / l);
  }
  const r = sub(p, s.center);
  const [ax, ay, az] = s.axes;
  const ix = s.half.x - s.round, iy = s.half.y - s.round, iz = s.half.z - s.round;
  const lx = dot(r, ax), ly = dot(r, ay), lz = dot(r, az);
  const cx = clamp(lx, -ix, ix), cy = clamp(ly, -iy, iy), cz = clamp(lz, -iz, iz);
  let ox = lx - cx, oy = ly - cy, oz = lz - cz;
  const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
  let sx = cx, sy = cy, sz = cz;
  if (ol > 1e-9) {
    sx += (ox / ol) * s.round; sy += (oy / ol) * s.round; sz += (oz / ol) * s.round;
  } else {
    // Point inside the inner box: project to nearest face.
    const fx = ix - Math.abs(lx), fy = iy - Math.abs(ly), fz = iz - Math.abs(lz);
    if (fx <= fy && fx <= fz) sx = Math.sign(lx || 1) * s.half.x;
    else if (fy <= fz) sy = Math.sign(ly || 1) * s.half.y;
    else sz = Math.sign(lz || 1) * s.half.z;
    ox = oy = oz = 0;
  }
  return v3(
    s.center.x + ax.x * sx + ay.x * sy + az.x * sz,
    s.center.y + ax.y * sx + ay.y * sy + az.y * sz,
    s.center.z + ax.z * sx + ay.z * sy + az.z * sz,
  );
}
