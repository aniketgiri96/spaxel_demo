import { describe, expect, it } from 'vitest';
import { cubeFillFraction, materialFill } from '../../src/occupancy/fill';
import { OccupancyEngine, findActiveCellAt } from '../../src/occupancy/occupancyEngine';
import { capsule, box } from '../../src/geometry/primitives';
import type { Part } from '../../src/geometry/primitives';
import { v3 } from '../../src/geometry/vec';
import { stepZoomLevel, zoomRegion, buildRegions, INITIAL_LATCH } from '../../src/grid/adaptive';
import { childIndices, indexToCenter, parentIndex, worldToIndex } from '../../src/grid/hierarchy';
import { formatResolution, LEVEL_RESOLUTION_MM } from '../../src/spatial/units';
import { SpaxelEngine } from '../../src/simulation/engine';

const part = (shape: Part['shape']): Part => ({ id: 'p', name: 'p', entityId: 'human', group: 'finger:index', shape });

describe('material fill (air filtering)', () => {
  it('is exact for axis-aligned and diagonal planes', () => {
    expect(cubeFillFraction(0, 1, 0, 0, 2)).toBeCloseTo(0.5, 9);
    expect(cubeFillFraction(-0.5, 1, 0, 0, 2)).toBeCloseTo(0.75, 6);
    expect(cubeFillFraction(0.5, 0, 0, 1, 2)).toBeCloseTo(0.25, 6);
    expect(cubeFillFraction(0, 1, 1, 1, 1)).toBeCloseTo(0.5, 6);
    expect(cubeFillFraction(-5, 1, 0, 0, 2)).toBe(1);
    expect(cubeFillFraction(5, 1, 0, 0, 2)).toBe(0);
  });
  it('matches Monte-Carlo volume for a corner-cutting plane', () => {
    const n = [0.3, 0.5, 0.81].map((c, _, a) => c / Math.hypot(...a));
    const s = 0.2, w = 1;
    let inside = 0;
    const N = 40;
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) for (let c = 0; c < N; c++) {
      const x = (a + 0.5) / N - 0.5, y = (b + 0.5) / N - 0.5, z = (c + 0.5) / N - 0.5;
      if (s + n[0] * x + n[1] * y + n[2] * z <= 0) inside++;
    }
    expect(cubeFillFraction(s, n[0], n[1], n[2], w)).toBeCloseTo(inside / N ** 3, 2);
  });
  it('total material volume of a voxelized capsule converges to its true volume', () => {
    const r = 8, len = 40;
    const shape = capsule(v3(0.3, 0.2, 0.1), v3(len + 0.3, 0.2, 0.1), r);
    const truth = Math.PI * r * r * len + (4 / 3) * Math.PI * r ** 3;
    const snap = new OccupancyEngine().compute([part(shape)], [{ center: v3(20, 0, 0), radius: 200, level: 2, reason: 't' }]);
    let vol = 0;
    for (const c of snap.cells.values()) vol += materialFill(c, snap.parts) * LEVEL_RESOLUTION_MM[c.level] ** 3;
    expect(Math.abs(vol - truth) / truth).toBeLessThan(0.01);
  });
});

describe('needle-tip precision levels', () => {
  it('extends the hierarchy to 0.4 mm and 0.08 mm with 125 children each', () => {
    expect(formatResolution(3)).toBe('0.4 mm');
    expect(formatResolution(4)).toBe('80 µm');
    const p = worldToIndex(v3(216.03, 1186.9, 97.91), 4);
    const parent = parentIndex(p);
    expect(childIndices(parent)).toHaveLength(125);
    const c = indexToCenter(p, 4);
    expect(Math.abs(c.x - 216.03)).toBeLessThanOrEqual(0.04 + 1e-9);
  });
  it('zoom level refines with hysteresis down to level 4', () => {
    expect(stepZoomLevel(0, 2000)).toBe(0);
    expect(stepZoomLevel(0, 60)).toBe(3);
    expect(stepZoomLevel(3, 15)).toBe(4);
    expect(stepZoomLevel(4, 22)).toBe(4);
    expect(stepZoomLevel(4, 45)).toBe(3);
    expect(stepZoomLevel(4, 6)).toBe(5);
    expect(formatResolution(5)).toBe('16 µm');
    expect(zoomRegion(v3(0, 0, 0), 4).radius).toBeLessThan(4);
  });
  it('zoom refinement applies in medium/fine/adaptive but not coarse', () => {
    const ctx = { fingertip: v3(0, 0, 0), robotPoint: v3(10, 0, 0), fingertipSelected: false, zoom: { center: v3(0, 0, 0), level: 4 as const } };
    expect(buildRegions('coarse', INITIAL_LATCH, ctx)).toHaveLength(0);
    for (const m of ['medium', 'fine', 'adaptive'] as const) expect(buildRegions(m, INITIAL_LATCH, ctx).some((r) => r.level === 4)).toBe(true);
  });
  it('produces 80 µm cells around a zoom point, never outside the surface', () => {
    const shape = box(v3(0, 0, 0), v3(20, 20, 20), [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)], 4);
    const snap = new OccupancyEngine().compute([part(shape)], [zoomRegion(v3(20, 3.3, 1.7), 4)]);
    expect(snap.counts[4]).toBeGreaterThan(100);
    const cell = findActiveCellAt(snap, v3(19.97, 3.31, 1.71));
    expect(cell?.level).toBe(4);
    for (const c of snap.cells.values()) if (c.level === 4) expect(c.sdf).toBeLessThanOrEqual(0.08 * Math.sqrt(3) / 2 + 1e-9);
  });
  it('engine re-voxelizes the fingertip at 0.08 mm when the camera zooms onto it', () => {
    const e = new SpaxelEngine('approach');
    e.seek(420);
    e.setCameraFocus(e.view.human.fingertip, 14);
    expect(e.view.recomputed).toBe(true);
    expect(e.view.counts[4]).toBeGreaterThan(0);
    const tip = e.view.human.fingertip;
    const dir = e.view.human.fingertipDir;
    const probe = { x: tip.x - dir.x * 0.05, y: tip.y - dir.y * 0.05, z: tip.z - dir.z * 0.05 };
    const cell = findActiveCellAt({ cells: e.view.cells } as never, probe);
    expect(cell?.level).toBe(4);
  });
});

describe('tight occupancy', () => {
  it('never reports a cell the surface does not enter, and loses no material', () => {
    const r = 8, len = 40;
    const shape = capsule(v3(0.3, 0.2, 0.1), v3(len + 0.3, 0.2, 0.1), r);
    for (const level of [1, 2] as const) {
      const snap = new OccupancyEngine().compute([part(shape)], [{ center: v3(20, 0, 0), radius: 200, level, reason: 't' }]);
      const w = LEVEL_RESOLUTION_MM[level];
      let vol = 0;
      for (const c of snap.cells.values()) {
        expect(c.fill).toBeGreaterThan(0);
        // surface must reach into the cube: centre no farther than the half-diagonal, and in practice much closer
        expect(c.sdf).toBeLessThan(w * Math.sqrt(3) / 2);
        vol += materialFill(c, snap.parts) * LEVEL_RESOLUTION_MM[c.level] ** 3;
      }
      const truth = Math.PI * r * r * len + (4 / 3) * Math.PI * r ** 3;
      expect(Math.abs(vol - truth) / truth).toBeLessThan(level === 1 ? 0.06 : 0.01);
    }
  });
});

import { isAirFiltered } from '../../src/occupancy/airFilter';

describe('air filter keeps body parts', () => {
  it('never removes a thin part whose cells are all mostly air', () => {
    // 37 mm-radius forearm in 50 mm cells: no cell reaches 50% fill.
    const snap = new OccupancyEngine().compute([part(capsule(v3(3, 7, 11), v3(260, 40, 20), 12))], []);
    const cells = [...snap.cells.values()];
    expect(cells.every((c) => materialFill(c, snap.parts) < 0.5)).toBe(true);
    expect(cells.filter((c) => isAirFiltered(snap.cells, c, 0.5, snap.parts))).toHaveLength(0);
  });
  it('strips thin skin from a thick part, and only next to a fuller cell', () => {
    const shape = box(v3(1, 2, 3), v3(120, 120, 120), [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)], 10);
    const snap = new OccupancyEngine().compute([part(shape)], []);
    const cells = [...snap.cells.values()];
    const removed = cells.filter((c) => isAirFiltered(snap.cells, c, 0.5, snap.parts));
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((c) => materialFill(c, snap.parts) < 0.5)).toBe(true);
    expect(cells.length - removed.length).toBeGreaterThan(0);
    expect(isAirFiltered(snap.cells, cells[0], 0, snap.parts)).toBe(false);
  });
  it('keeps every part of the human and robot represented at any filter setting', () => {
    const e = new SpaxelEngine('approach');
    for (const t of [0.25, 0.5, 0.95]) {
      const seen = new Set<number>();
      for (const c of e.view.cells.values()) if (!isAirFiltered(e.view.cells, c, t, e.view.parts)) seen.add(c.partIndex);
      const before = new Set([...e.view.cells.values()].map((c) => c.partIndex));
      // every part that owned cells still owns at least one
      for (const p of before) expect(seen.has(p), `${e.view.parts[p].id} @${t}`).toBe(true);
    }
  });
});
