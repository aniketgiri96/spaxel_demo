import { describe, expect, it } from 'vitest';
import {
  cellBounds, childIndices, indexToCenter, keyToId, packKey, parentIndex, parentKey, unpackKey, worldToIndex,
} from '../../src/grid/hierarchy';
import { formatTimestamp } from '../../src/spatial/units';

describe('grid hierarchy', () => {
  it('maps world positions to indices with floor semantics (negative coords too)', () => {
    expect(worldToIndex({ x: 241, y: 90, z: 161 }, 2)).toEqual({ i: 120, j: 45, k: 80 });
    expect(worldToIndex({ x: -0.1, y: -50, z: 49.99 }, 0)).toEqual({ i: -1, j: -1, k: 0 });
  });
  it('round-trips centers back to the same index', () => {
    for (const level of [0, 1, 2] as const) {
      const idx = { i: -17, j: 33, k: 4 };
      expect(worldToIndex(indexToCenter(idx, level), level)).toEqual(idx);
    }
  });
  it('cell centre is the middle of its bounds', () => {
    const b = cellBounds({ i: 2, j: -1, k: 0 }, 1);
    expect(b.min).toEqual({ x: 20, y: -10, z: 0 });
    expect(b.max).toEqual({ x: 30, y: 0, z: 10 });
    expect(indexToCenter({ i: 2, j: -1, k: 0 }, 1)).toEqual({ x: 25, y: -5, z: 5 });
  });
  it('a 50 mm parent contains exactly 125 children of 10 mm that map back to it', () => {
    const parent = { i: -3, j: 7, k: 0 };
    const kids = childIndices(parent);
    expect(kids).toHaveLength(125);
    expect(new Set(kids.map((c) => `${c.i},${c.j},${c.k}`)).size).toBe(125);
    for (const c of kids) expect(parentIndex(c)).toEqual(parent);
  });
  it('children are spatially contained in the parent', () => {
    const parent = { i: 1, j: 2, k: -2 };
    const pb = cellBounds(parent, 1);
    for (const c of childIndices(parent)) {
      const cb = cellBounds(c, 2);
      expect(cb.min.x).toBeGreaterThanOrEqual(pb.min.x);
      expect(cb.max.z).toBeLessThanOrEqual(pb.max.z);
    }
  });
  it('packs and unpacks keys losslessly', () => {
    const k = packKey(2, -32768, 32767, 0);
    expect(unpackKey(k)).toEqual({ level: 2, i: -32768, j: 32767, k: 0 });
    expect(Number.isSafeInteger(packKey(5, 65535, 124821, 32767))).toBe(true);
    expect(keyToId(packKey(1, 3, -4, 5))).toBe('L1:3:-4:5');
  });
  it('rejects out-of-range indices', () => {
    expect(() => packKey(0, 70000, 0, 0)).toThrow(RangeError);
  });
  it('computes parent keys', () => {
    expect(parentKey(packKey(2, 12, -1, 4))).toBe(packKey(1, 2, -1, 0));
    expect(parentKey(packKey(0, 1, 1, 1))).toBeNull();
  });
  it('formats timestamps', () => {
    expect(formatTimestamp(3_600_000_000)).toBe('00:03.600');
    expect(formatTimestamp(61_005_000_000)).toBe('01:01.005');
  });
});
