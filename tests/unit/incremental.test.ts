import { describe, expect, it } from 'vitest';
import { OccupancyEngine } from '../../src/occupancy/occupancyEngine';
import { SpaxelEngine } from '../../src/simulation/engine';
import { buildHumanPose } from '../../src/simulation/human';
import { buildRobotPose } from '../../src/simulation/robot';
import { baseLevelFor, zoomRegion } from '../../src/grid/adaptive';
import { raycastParts } from '../../src/geometry/raycast';
import { findActiveCellAt } from '../../src/occupancy/occupancyEngine';

describe('incremental occupancy', () => {
  const e = new SpaxelEngine('approach');

  it('equals a from-scratch computation after many incremental frames', () => {
    e.seek(430);
    const rec = e.store.frame(430);
    const human = buildHumanPose(rec.human);
    const robot = buildRobotPose(rec.robot);
    const fresh = new OccupancyEngine().compute([...human.parts, ...robot.parts], rec.regions, baseLevelFor(rec.mode), rec.robotCoarse ? (p) => p >= human.parts.length : undefined);
    const live = e.store.cellsAt(430); // the recorded cells (the paused view re-resolves a moving robot at 10 mm)
    expect(live.size).toBe(fresh.cells.size);
    for (const [k, c] of fresh.cells) {
      expect(live.get(k)?.partIndex).toBe(c.partIndex);
      // parts are considered unmoved below 0.001 mm, so a reused 2 mm cell's fill may differ by ~0.0005
      expect(live.get(k)?.fill).toBeCloseTo(c.fill, 2);
    }
    expect([...rec.counts]).toEqual([...fresh.counts]);
  });

  it('reports only changed cells in its diff', () => {
    const occ = new OccupancyEngine();
    const rec = e.store.frame(100);
    const parts = [...buildHumanPose(rec.human).parts, ...buildRobotPose(rec.robot).parts];
    const first = occ.compute(parts, []);
    expect(first.diff.entered.length).toBe(first.cells.size);
    const again = occ.compute(parts, []);
    expect(again.diff.entered.length + again.diff.updated.length + again.diff.exited.length).toBe(0);
    const zoomed = occ.compute(parts, [zoomRegion({ x: -368, y: 1620, z: 0 }, 2)]);
    expect(zoomed.diff.entered.length).toBeGreaterThan(0);
    expect(zoomed.diff.entered.length).toBeLessThan(zoomed.cells.size);
  });
});

describe('precision where you look', () => {
  it('refines to 0.08 mm, then 16 µm, on any body surface the viewer zooms into', () => {
    const e = new SpaxelEngine('approach');
    e.seek(492); // robot standing at the fingertip
    // Look at the robot head and the human shin — far from the hand.
    for (const [origin, dir] of [
      [{ x: -200, y: 1640, z: 5 }, { x: 1, y: 0, z: 0 }],
      [{ x: -452, y: 300, z: -100 + 400 }, { x: 0, y: 0, z: -1 }],
    ] as const) {
      const hit = raycastParts(e.view.parts, origin, dir, 5000);
      expect(hit).not.toBeNull();
      const p = { x: origin.x + dir.x * hit!, y: origin.y + dir.y * hit!, z: origin.z + dir.z * hit! };
      e.setCameraFocus(p, 12);
      const inside = { x: p.x + dir.x * 0.02, y: p.y + dir.y * 0.02, z: p.z + dir.z * 0.02 };
      const cell = findActiveCellAt({ cells: e.view.cells } as never, inside);
      expect(cell?.level).toBe(4);
      expect(e.view.counts[4]).toBeGreaterThan(500);
      // closer still → 16 µm cells at the same surface point
      e.setCameraFocus(p, 5);
      const finest = findActiveCellAt({ cells: e.view.cells } as never, { x: p.x + dir.x * 0.004, y: p.y + dir.y * 0.004, z: p.z + dir.z * 0.004 });
      expect(finest?.level).toBe(5);
      expect(e.view.counts[5]).toBeGreaterThan(500);
      console.log('zoom counts', e.view.counts.join('/'));
    }
  });
});
