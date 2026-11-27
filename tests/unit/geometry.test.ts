import { describe, expect, it } from 'vitest';
import { closestSegmentSegment, minPartDistance, shapeDistance } from '../../src/geometry/distance';
import { box, capsule, closestPointOnShape, sdf, sphere, shapeAabb } from '../../src/geometry/primitives';
import type { Part } from '../../src/geometry/primitives';
import { v3 } from '../../src/geometry/vec';

const AXES = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)] as const;

describe('closestSegmentSegment', () => {
  it('finds perpendicular crossing segments distance', () => {
    const r = closestSegmentSegment(v3(-10, 0, 0), v3(10, 0, 0), v3(0, 5, -10), v3(0, 5, 10));
    expect(r.dist).toBeCloseTo(5, 9);
    expect(r.c1.x).toBeCloseTo(0, 9);
    expect(r.c2.y).toBeCloseTo(5, 9);
  });
  it('handles parallel segments', () => {
    const r = closestSegmentSegment(v3(0, 0, 0), v3(10, 0, 0), v3(0, 3, 0), v3(10, 3, 0));
    expect(r.dist).toBeCloseTo(3, 9);
  });
  it('handles endpoint-to-endpoint configurations', () => {
    const r = closestSegmentSegment(v3(0, 0, 0), v3(1, 0, 0), v3(4, 4, 0), v3(5, 5, 0));
    expect(r.dist).toBeCloseTo(5, 9);
  });
});

describe('shape SDF', () => {
  it('capsule sdf is distance to axis minus radius', () => {
    const c = capsule(v3(0, 0, 0), v3(100, 0, 0), 10);
    expect(sdf(c, v3(50, 30, 0))).toBeCloseTo(20, 9);
    expect(sdf(c, v3(50, 0, 0))).toBeCloseTo(-10, 9);
    expect(sdf(c, v3(-20, 0, 0))).toBeCloseTo(10, 9);
  });
  it('rounded box sdf matches expected values', () => {
    const b = box(v3(0, 0, 0), v3(50, 20, 10), AXES, 5);
    expect(sdf(b, v3(60, 0, 0))).toBeCloseTo(10, 9);
    expect(sdf(b, v3(0, 0, 0))).toBeCloseTo(-10, 9);
    // corner region: inner corner (45,15,5), rounding 5
    expect(sdf(b, v3(55, 25, 5))).toBeCloseTo(Math.sqrt(200) - 5, 9);
  });
  it('closest point on box lies on its surface', () => {
    const b = box(v3(10, 0, 0), v3(20, 20, 20), AXES, 4);
    const p = closestPointOnShape(b, v3(100, 50, -5));
    expect(Math.abs(sdf(b, p))).toBeLessThan(1e-9);
  });
  it('aabb encloses a rotated box', () => {
    const s = Math.SQRT1_2;
    const b = box(v3(0, 0, 0), v3(10, 10, 10), [v3(s, s, 0), v3(-s, s, 0), v3(0, 0, 1)]);
    const bb = shapeAabb(b);
    expect(bb.max.x).toBeCloseTo(10 * Math.SQRT2, 9);
    expect(bb.max.z).toBeCloseTo(10, 9);
  });
});

describe('shapeDistance', () => {
  it('capsule-capsule surface distance', () => {
    const r = shapeDistance(capsule(v3(0, 0, 0), v3(0, 100, 0), 10), capsule(v3(50, 0, 50), v3(50, 0, -50), 15));
    expect(r.distance).toBeCloseTo(25, 9);
    expect(r.pointA.x).toBeCloseTo(10, 9);
    expect(r.pointB.x).toBeCloseTo(35, 9);
  });
  it('sphere-sphere distance', () => {
    expect(shapeDistance(sphere(v3(0, 0, 0), 5), sphere(v3(20, 0, 0), 5)).distance).toBeCloseTo(10, 9);
  });
  it('capsule-box distance via convex search', () => {
    const b = box(v3(0, 0, 0), v3(50, 50, 50), AXES, 0);
    const c = capsule(v3(80, -100, 0), v3(80, 100, 0), 10);
    const r = shapeDistance(c, b);
    expect(r.distance).toBeCloseTo(20, 6);
    expect(r.pointB.x).toBeCloseTo(50, 6);
    const flipped = shapeDistance(b, c);
    expect(flipped.distance).toBeCloseTo(20, 6);
    expect(flipped.pointA.x).toBeCloseTo(50, 6);
  });
  it('capsule touching box gives zero distance', () => {
    const b = box(v3(0, 0, 0), v3(50, 50, 50), AXES, 10);
    const r = shapeDistance(sphere(v3(0, 0, 60), 10), b);
    expect(r.distance).toBeCloseTo(0, 6);
  });
  it('box-box distance via alternating projection', () => {
    const a = box(v3(0, 0, 0), v3(10, 10, 10), AXES);
    const b = box(v3(35, 0, 0), v3(10, 10, 10), AXES);
    expect(shapeDistance(a, b).distance).toBeCloseTo(15, 5);
  });
  it('minPartDistance returns the nearest pair', () => {
    const mk = (id: string, s: ReturnType<typeof sphere>, entityId: 'human' | 'robot'): Part => ({
      id, name: id, entityId, group: 'g', shape: s,
    });
    const hs = [mk('h1', sphere(v3(0, 0, 0), 5), 'human'), mk('h2', sphere(v3(50, 0, 0), 5), 'human')];
    const rs = [mk('r1', sphere(v3(100, 0, 0), 5), 'robot'), mk('r2', sphere(v3(500, 0, 0), 5), 'robot')];
    const r = minPartDistance(hs, rs);
    expect(r?.partA.id).toBe('h2');
    expect(r?.partB.id).toBe('r1');
    expect(r?.distance).toBeCloseTo(40, 9);
  });
});

import { focusOnParts, raycastParts } from '../../src/geometry/raycast';

describe('raycastParts', () => {
  const parts: Part[] = [{ id: 's', name: 's', entityId: 'human', group: 'g', shape: sphere(v3(100, 0, 0), 10) }];
  it('hits the exact surface distance', () => {
    expect(raycastParts(parts, v3(0, 0, 0), v3(1, 0, 0), 1000)).toBeCloseTo(90, 2);
  });
  it('returns null when the ray misses or the surface is out of range', () => {
    expect(raycastParts(parts, v3(0, 0, 0), v3(0, 1, 0), 1000)).toBeNull();
    expect(raycastParts(parts, v3(0, 0, 0), v3(1, 0, 0), 50)).toBeNull();
  });
});

describe('focusOnParts', () => {
  const parts: Part[] = [{ id: 's', name: 's', entityId: 'human', group: 'g', shape: sphere(v3(100, 0, 0), 10) }];
  it('returns the hit point when the ray hits', () => {
    const f = focusOnParts(parts, v3(0, 0, 0), v3(1, 0, 0), 1000);
    expect(f?.hit).toBe(true);
    expect(f?.point.x).toBeCloseTo(90, 2);
  });
  it('snaps to the nearest surface point when the ray passes beside the body', () => {
    const f = focusOnParts(parts, v3(0, 14, 0), v3(1, 0, 0), 1000);
    expect(f?.hit).toBe(false);
    expect(f?.point.x).toBeCloseTo(100, 0);
    expect(f?.point.y).toBeCloseTo(10, 1);
  });
});
