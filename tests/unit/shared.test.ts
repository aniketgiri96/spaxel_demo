import { describe, expect, it } from 'vitest';
import { SpaxelEngine } from '../../src/simulation/engine';
import { envIndex, envKey, voxelizeTriangles } from '../../src/occupancy/environment';
import { KEEP_OUT_CELLS, coarseCells, dilate, lookAhead, robotBodyFilter } from '../../src/simulation/sharedSpace';
import { TOUCH_GAP_KEYS, TOUCH_START_S } from '../../src/simulation/scenarios';
import { buildRobotPose } from '../../src/simulation/robot';
import { buildHumanPose } from '../../src/simulation/human';

describe('environment cells', () => {
  it('packs and unpacks cell indices', () => {
    expect(envIndex(envKey(-37, 12, 2047))).toEqual({ i: -37, j: 12, k: 2047 });
  });
  it('voxelizes every 50 mm cell a triangle passes through', () => {
    const out = new Set<number>();
    // a 1 m × 1 m floor quad at y = 10 mm, given in metres with a metres→mm matrix
    const pos = [0, 0.01, 0, 1, 0.01, 0, 1, 0.01, 1, 0, 0.01, 1];
    const m = [1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1];
    voxelizeTriangles(pos, [0, 1, 2, 0, 2, 3], m, out);
    for (let i = 0; i < 20; i++) for (let k = 0; k < 20; k++) expect(out.has(envKey(i, 0, k))).toBe(true);
    for (const key of out) expect(envIndex(key).j).toBe(0);
  });
});

describe('cell-based planning', () => {
  it('dilates a cell by the margin in every direction', () => {
    const d = dilate(new Set([envKey(0, 10, 0)]), 2);
    expect(d.size).toBe(125);
    expect(d.has(envKey(-2, 12, 2))).toBe(true);
    expect(d.has(envKey(3, 10, 0))).toBe(false);
  });
  it('reports the free cells ahead and what blocks them', () => {
    const robot = new Set([envKey(20, 10, 0)]);
    expect(lookAhead(robot, new Set([envKey(15, 10, 0)]), null)).toEqual({ freeCells: 4, blockedBy: 'person' });
    expect(lookAhead(robot, new Set(), new Set([envKey(18, 10, 0)]))).toEqual({ freeCells: 1, blockedBy: 'room' });
    expect(lookAhead(robot, new Set([envKey(20, 10, 0)]), null).freeCells).toBe(-1);
    expect(lookAhead(robot, new Set(), new Set([envKey(18, 0, 0)])).blockedBy).toBeNull(); // floor-level cells do not block
  });
});

describe('shared-space scenario', () => {
  const e = new SpaxelEngine('shared');
  e.seek(e.lastFrame);
  const f = (t: number) => e.store.frame(Math.round(t * 60));
  const gapCells = (frame: number) => {
    const cells = e.store.cellsAt(frame);
    const parts = [...buildHumanPose(e.store.frame(frame).human).parts, ...buildRobotPose(e.store.frame(frame).robot).parts];
    const robot = coarseCells(cells, 'robot', robotBodyFilter(parts)), human = coarseCells(cells, 'human');
    let min = Infinity;
    const h = [...human].map(envIndex);
    for (const rk of robot) { const r = envIndex(rk); for (const q of h) min = Math.min(min, Math.max(Math.abs(r.i - q.i), Math.abs(r.j - q.j), Math.abs(r.k - q.k))); }
    return min;
  };

  it('the robot walks in and stops at the margin around the person — because of the cells', () => {
    expect(f(0.5).plan!.state).toBe('advancing');
    expect(f(1.5).robot.rootX!).toBeLessThan(f(0.2).robot.rootX! - 300);
    const hold = f(6.5);
    expect(hold.plan!.state).toBe('holding');
    expect(hold.plan!.blockedBy).toBe('person');
    expect(Math.abs(hold.plan!.speed)).toBeLessThan(5);
    expect(gapCells(390)).toBeGreaterThan(KEEP_OUT_CELLS);
    expect(hold.proximity.distanceMm).toBeGreaterThan(100);
  });
  it('when the hand pulls back, free space opens and the robot advances', () => {
    expect(f(10.5).robot.rootX!).toBeLessThan(f(6.5).robot.rootX! - 100);
    expect(f(11).plan!.state).toBe('holding');
  });
  it('when the hand reaches forward, the keep-out zone moves onto the robot and it retreats', () => {
    const states = e.store.range(Math.round(11.4 * 60), Math.round(13.5 * 60)).map((r) => r.plan!.state);
    expect(states).toContain('retreating');
    expect(f(15.5).robot.rootX!).toBeGreaterThan(f(11).robot.rootX! + 50);
  });
  it('never touches the person and is deterministic', () => {
    // Up to the deliberate touch, the robot keeps clear of the person.
    for (const r of e.store.range(0, Math.round(TOUCH_START_S * 60))) expect(r.proximity.distanceMm).toBeGreaterThan(40);
    const again = new SpaxelEngine('shared');
    again.seek(400);
    expect(again.store.frame(400).robot.rootX).toBe(e.store.frame(400).robot.rootX);
  });
  it('a room obstacle in the lane stops the robot before the person does', () => {
    const blocked = new SpaxelEngine('shared');
    const wall = new Set<number>();
    for (let j = 2; j < 36; j++) for (let k = -8; k <= 8; k++) wall.add(envKey(24, j, k)); // a wall at x = 1200 mm
    blocked.environment = wall;
    blocked.loadScenario('shared');
    blocked.seek(360);
    const r = blocked.store.frame(360);
    expect(r.plan!.blockedBy).toBe('room');
    expect(r.plan!.state).toBe('holding');
    expect(r.robot.rootX!).toBeGreaterThan(1300);
  });
});

import { forEachShellCell } from '../../src/occupancy/voxelizer';
import { OccupancyEngine } from '../../src/occupancy/occupancyEngine';
import { capsule, box } from '../../src/geometry/primitives';
import { v3 } from '../../src/geometry/vec';
import { keyCenter, packKey } from '../../src/grid/hierarchy';
import { sdf } from '../../src/geometry/primitives';

describe('walking robot at 10 mm', () => {
  it('the fast shell voxelizer finds exactly the engine\'s surface cells for a shape', () => {
    for (const shape of [capsule(v3(3, 7, 11), v3(140, 60, 20), 44), box(v3(20, 30, 10), v3(60, 90, 45), [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)], 18)]) {
      const part = { id: 'p', name: 'p', entityId: 'robot' as const, group: 'g', shape };
      const snap = new OccupancyEngine().compute([part], [], 1);
      const engineShell = new Set([...snap.cells.values()].filter((c) => c.level === 1 && c.fill < 1 && c.sdf > -10 * Math.sqrt(3) / 2).map((c) => c.key));
      const shell = new Set<number>();
      forEachShellCell(shape, 1, (i, j, k) => shell.add(packKey(1, i, j, k)));
      expect(shell.size).toBeGreaterThan(500);
      const missing = [...engineShell].filter((key) => !shell.has(key));
      const extra = [...shell].filter((key) => !snap.cells.has(key));
      // Brute-force truth for every disputed cell: does any of 12³ sample points lie inside the shape?
      const hasMaterial = (key: number) => {
        const c = keyCenter(key);
        for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) for (let d = 0; d < 12; d++) {
          if (sdf(shape, { x: c.x - 5 + (a + 0.5) * 10 / 12, y: c.y - 5 + (b + 0.5) * 10 / 12, z: c.z - 5 + (d + 0.5) * 10 / 12 }) <= 0) return true;
        }
        return false;
      };
      console.log('shell', shell.size, 'engine-only', missing.length, 'with material', missing.filter(hasMaterial).length, '| shell-only', extra.length, 'with material', extra.filter(hasMaterial).length);
      expect(extra.length).toBe(0);
      expect(missing.filter(hasMaterial).length).toBe(0);
    }
  });
  it('is drawn from the parts while playing and becomes full inspectable cells when paused', () => {
    const e = new SpaxelEngine('shared');
    e.play();
    for (let n = 0; n < 90; n++) e.update(1 / 60);
    expect(e.view.record.robotCoarse).toBe(true);
    expect(e.view.robotPreview).toBe(true);
    const robotL1 = () => [...e.view.cells.values()].filter((c) => c.level === 1 && !(c.entityMask & 1)).length;
    expect(robotL1()).toBe(0);
    e.pause();
    expect(e.view.robotPreview).toBe(false);
    expect(robotL1()).toBeGreaterThan(20000);
    e.play();
    expect(e.view.robotPreview).toBe(true);
    expect(robotL1()).toBe(0);
  });
});

describe('the robot touches the fingertip', () => {
  const e = new SpaxelEngine('shared');
  e.seek(e.lastFrame);
  const at = (tAfterStart: number) => e.store.frame(Math.round((TOUCH_START_S + tAfterStart) * 60));

  it('stands still while its arm reaches', () => {
    expect(at(1).robot.rootX).toBe(at(6).robot.rootX);
    expect(at(3).plan!.state).toBe('holding');
  });
  it('closes the gap between the two fingertips exactly as scripted, down to 0 mm', () => {
    for (const [t, gap] of TOUCH_GAP_KEYS.slice(1, 7)) {
      const r = at(t);
      expect(r.proximity.distanceMm).toBeCloseTo(gap, 3);
      if (gap <= 100) {
        expect(r.proximity.robotPartId).toBe('robot.hand.l.f0');
        expect(r.proximity.humanPartId).toBe('human.hand.r.index.distal');
      }
    }
    expect(at(6).state).toBe('contact');
    expect(at(6).proximity.distanceMm).toBeLessThan(1e-3);
  });
  it('fires each proximity event once during the touch and refines to 2 mm at the fingertips', () => {
    const touch = e.store.events.filter((ev) => ev.frameId >= Math.round(TOUCH_START_S * 60));
    for (const type of ['APPROACHING', 'INTERACTION_REGION', 'NEAR_ROBOT', 'CRITICAL_PROXIMITY', 'CONTACT_CANDIDATE', 'RETRACTION']) {
      expect(touch.filter((ev) => ev.type === type)).toHaveLength(1);
    }
    expect(at(5.6).counts[2]).toBeGreaterThan(0);
    // the person's finger is always at 2 mm; the robot's digit adds its own 2 mm cells as it closes in
    expect(at(5.6).counts[2]).toBeGreaterThan(at(0.2).counts[2]);
    expect(at(5.6).regions.map((r) => r.reason)).toContain('Robot reaching');
  });
  it('lowers the arm again afterwards', () => {
    expect(e.store.frame(e.lastFrame).robot.reach!.blend).toBeCloseTo(0, 6);
    expect(e.store.frame(e.lastFrame).proximity.distanceMm).toBeGreaterThan(100);
  });
});
