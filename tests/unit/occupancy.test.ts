import { describe, expect, it } from 'vitest';
import { OccupancyEngine, findActiveCellAt } from '../../src/occupancy/occupancyEngine';
import { voxelizeShape } from '../../src/occupancy/voxelizer';
import { capsule, sphere } from '../../src/geometry/primitives';
import type { Part } from '../../src/geometry/primitives';
import { v3 } from '../../src/geometry/vec';
import { parentKey, unpackKey } from '../../src/grid/hierarchy';
import { INITIAL_LATCH, buildRegions, stepLatch, stepZoomLevel, targetLevelForCell } from '../../src/grid/adaptive';
import type { RefineRegion } from '../../src/grid/adaptive';

const part = (id: string, shape: Part['shape'], entityId: 'human' | 'robot' = 'human'): Part => ({ id, name: id, entityId, group: 'g', shape });

describe('voxelizer', () => {
  it('cell count of a sphere approximates its volume at fine resolution (conservative bound)', () => {
    const r = 20;
    const res = voxelizeShape(sphere(v3(1, 1, 1), r), 2);
    const solidCells = (4 / 3) * Math.PI * r ** 3 / 8;
    // Conservative surface inclusion adds a shell, but count must stay within a sensible band.
    expect(res.keys.length).toBeGreaterThan(solidCells);
    expect(res.keys.length).toBeLessThan(solidCells * 1.9);
  });
  it('every voxel of a capsule is within half a cell diagonal of the surface', () => {
    const res = voxelizeShape(capsule(v3(0, 0, 0), v3(60, 10, 0), 8), 1);
    for (const d of res.sdf) expect(d).toBeLessThanOrEqual(10 * Math.sqrt(3) / 2 + 1e-6);
  });
});

describe('adaptive latch', () => {
  it('refines at 200/30 mm and coarsens only past 230/40 mm', () => {
    let l = stepLatch(INITIAL_LATCH, 210);
    expect(l.medium).toBe(false);
    l = stepLatch(l, 199);
    expect(l.medium).toBe(true);
    l = stepLatch(l, 225);
    expect(l.medium).toBe(true);
    l = stepLatch(l, 231);
    expect(l.medium).toBe(false);
    l = stepLatch(stepLatch(l, 29), 35);
    expect(l.fine).toBe(true);
  });
  it('does not flicker when distance oscillates around a threshold', () => {
    let l = INITIAL_LATCH;
    const states: boolean[] = [];
    for (let n = 0; n < 40; n++) {
      l = stepLatch(l, 200 + (n % 2 === 0 ? -3 : 3));
      states.push(l.medium);
    }
    expect(states.slice(1).every(Boolean)).toBe(true);
  });
  it('zoom level has hysteresis', () => {
    expect(stepZoomLevel(0, 600)).toBe(1);
    expect(stepZoomLevel(1, 800)).toBe(1);
    expect(stepZoomLevel(1, 1500)).toBe(0);
    expect(stepZoomLevel(2, 300)).toBe(2);
  });
  it('builds no regions in coarse mode and level-2 regions in fine mode', () => {
    const ctx = { fingertip: v3(0, 0, 0), robotPoint: v3(10, 0, 0), fingertipSelected: false, zoom: null };
    expect(buildRegions('coarse', INITIAL_LATCH, ctx)).toHaveLength(0);
    expect(buildRegions('fine', INITIAL_LATCH, ctx).some((r) => r.level === 2)).toBe(true);
    expect(buildRegions('adaptive', INITIAL_LATCH, { ...ctx, fingertipSelected: true }).some((r) => r.level === 2)).toBe(true);
  });
  it('target level reflects overlapping regions', () => {
    const regions: RefineRegion[] = [{ center: v3(25, 25, 25), radius: 5, level: 2, reason: 't' }];
    expect(targetLevelForCell({ i: 0, j: 0, k: 0 }, 0, regions)).toBe(2);
    expect(targetLevelForCell({ i: 5, j: 0, k: 0 }, 0, regions)).toBe(0);
  });
});

describe('occupancy engine hierarchy', () => {
  const parts = [part('finger', capsule(v3(0, 0, 0), v3(80, 0, 0), 9)), part('arm', capsule(v3(300, 0, 0), v3(300, 200, 0), 40), 'robot')];
  const regions: RefineRegion[] = [
    { center: v3(80, 0, 0), radius: 60, level: 1, reason: 't' },
    { center: v3(85, 0, 0), radius: 15, level: 2, reason: 't' },
  ];

  it('never stores an active cell together with an active ancestor', () => {
    const snap = new OccupancyEngine().compute(parts, regions);
    for (const key of snap.cells.keys()) {
      let p = parentKey(key);
      while (p !== null) {
        expect(snap.cells.has(p)).toBe(false);
        p = parentKey(p);
      }
    }
    expect(snap.counts[2]).toBeGreaterThan(0);
    expect(snap.counts[1]).toBeGreaterThan(0);
  });
  it('refined parents list exactly their active descendants', () => {
    const snap = new OccupancyEngine().compute(parts, regions);
    for (const [pk, kids] of snap.refined) {
      expect(snap.cells.has(pk)).toBe(false);
      for (const ck of kids) expect(parentKey(ck)).toBe(pk);
    }
  });
  it('assigns entity masks', () => {
    const snap = new OccupancyEngine().compute(parts, []);
    const robotCells = [...snap.cells.values()].filter((c) => c.entityMask & 2);
    expect(robotCells.length).toBeGreaterThan(0);
    expect(robotCells.every((c) => snap.parts[c.partIndex].entityId === 'robot')).toBe(true);
  });
  it('finds the finest active cell at a point', () => {
    const snap = new OccupancyEngine().compute(parts, regions);
    const c = findActiveCellAt(snap, v3(85, 0.5, 0.5));
    expect(c?.level).toBe(2);
    expect(unpackKey(c!.key).i).toBe(42);
  });
  it('reuses cached voxelization when a part does not move', () => {
    const eng = new OccupancyEngine();
    const a = eng.voxelizePart(parts[0]);
    expect(eng.voxelizePart(parts[0])).toBe(a);
    expect(eng.voxelizePart({ ...parts[0], shape: capsule(v3(1, 0, 0), v3(81, 0, 0), 9) })).not.toBe(a);
  });
});
