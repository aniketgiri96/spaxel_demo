import type { Vec3 } from '../spatial/types';

/** Small allocation-light vector helpers on plain {x,y,z} objects (engine hot paths avoid three.js objects). */

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const ZERO: Vec3 = v3(0, 0, 0);
export const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 =>
  v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => v3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);

export function normalize(a: Vec3): Vec3 {
  const l = length(a);
  return l > 1e-12 ? scale(a, 1 / l) : v3(0, 0, 0);
}

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Rotates vector v around unit axis by angle (Rodrigues). */
export function rotateAround(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = axis;
  const kxv = cross(k, v);
  const kdv = dot(k, v);
  return v3(
    v.x * c + kxv.x * s + k.x * kdv * (1 - c),
    v.y * c + kxv.y * s + k.y * kdv * (1 - c),
    v.z * c + kxv.z * s + k.z * kdv * (1 - c),
  );
}

/** Orthonormal frame: x = forward, y = up (orthogonalised), z = x × y. */
export interface Frame {
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
}

export function makeFrame(origin: Vec3, forward: Vec3, upHint: Vec3): Frame {
  const x = normalize(forward);
  const z = normalize(cross(x, upHint));
  const y = cross(z, x);
  return { origin, x, y, z };
}

export function frameToWorld(f: Frame, local: Vec3): Vec3 {
  return v3(
    f.origin.x + f.x.x * local.x + f.y.x * local.y + f.z.x * local.z,
    f.origin.y + f.x.y * local.x + f.y.y * local.y + f.z.y * local.z,
    f.origin.z + f.x.z * local.x + f.y.z * local.y + f.z.z * local.z,
  );
}

export function frameDirToWorld(f: Frame, local: Vec3): Vec3 {
  return v3(
    f.x.x * local.x + f.y.x * local.y + f.z.x * local.z,
    f.x.y * local.x + f.y.y * local.y + f.z.y * local.z,
    f.x.z * local.x + f.y.z * local.y + f.z.z * local.z,
  );
}
