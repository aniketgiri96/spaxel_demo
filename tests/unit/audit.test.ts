import { describe, expect, it } from 'vitest';
import { SpaxelEngine, fingertipCell } from '../../src/simulation/engine';
import { sdfXYZ } from '../../src/geometry/primitives';
import type { Part } from '../../src/geometry/primitives';
import { minPartDistance } from '../../src/geometry/distance';
import { findActiveCellAt } from '../../src/occupancy/occupancyEngine';
import type { ActiveCell } from '../../src/occupancy/occupancyEngine';
import { materialFill } from '../../src/occupancy/fill';
import { cellBounds, keyCenter, unpackKey } from '../../src/grid/hierarchy';
import { LEVEL_RESOLUTION_MM, frameToNs } from '../../src/spatial/units';
import { interactingHumanParts } from '../../src/temporal/proximity';
import { inspect } from '../../src/inspector/inspect';

/** Independent brute-force audit of the numbers the demo displays. */

const union = (parts: readonly Part[], x: number, y: number, z: number) => {
  let m = Infinity;
  for (const p of parts) m = Math.min(m, sdfXYZ(p.shape, x, y, z));
  return m;
};
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/** Random points on a part's surface (projected from random points near it by SDF gradient descent). */
function surfaceSamples(part: Part, n: number): [number, number, number][] {
  const s = part.shape;
  const c = s.kind === 'capsule' ? [(s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2, (s.a.z + s.b.z) / 2] : [s.center.x, s.center.y, s.center.z];
  const ext = s.kind === 'capsule' ? Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z) / 2 + s.radius : Math.hypot(s.half.x, s.half.y, s.half.z);
  const out: [number, number, number][] = [];
  while (out.length < n) {
    let x = c[0] + (rnd() * 2 - 1) * ext, y = c[1] + (rnd() * 2 - 1) * ext, z = c[2] + (rnd() * 2 - 1) * ext;
    for (let it = 0; it < 6; it++) {
      const d = sdfXYZ(s, x, y, z);
      const h = 1e-3;
      const gx = sdfXYZ(s, x + h, y, z) - sdfXYZ(s, x - h, y, z), gy = sdfXYZ(s, x, y + h, z) - sdfXYZ(s, x, y - h, z), gz = sdfXYZ(s, x, y, z + h) - sdfXYZ(s, x, y, z - h);
      const l = Math.hypot(gx, gy, gz) || 1;
      x -= (gx / l) * d; y -= (gy / l) * d; z -= (gz / l) * d;
    }
    if (Math.abs(sdfXYZ(s, x, y, z)) < 1e-4) out.push([x, y, z]);
  }
  return out;
}

const engine = new SpaxelEngine('approach');
engine.seek(engine.lastFrame);
const report: string[] = [];

describe('data audit', () => {
  it('distance: closest points lie on the surfaces and no sampled surface point is closer', () => {
    let worst = 0;
    for (const f of [0, 120, 180, 276, 360, 420, 470, 492, 600, 700]) {
      engine.seek(f);
      const v = engine.view;
      const p = v.record.proximity;
      const d = p.distanceMm;
      expect(Math.abs(union(v.human.parts, p.humanPoint.x, p.humanPoint.y, p.humanPoint.z))).toBeLessThan(1e-3);
      expect(Math.abs(union(v.robot.parts, p.robotPoint.x, p.robotPoint.y, p.robotPoint.z))).toBeLessThan(1e-3);
      expect(Math.abs(Math.hypot(p.humanPoint.x - p.robotPoint.x, p.humanPoint.y - p.robotPoint.y, p.humanPoint.z - p.robotPoint.z) - d)).toBeLessThan(1e-4);
      let best = Infinity;
      for (const part of interactingHumanParts(v.human.parts)) for (const [x, y, z] of surfaceSamples(part, 1500)) best = Math.min(best, union(v.robot.parts, x, y, z));
      // sampling can only find distances ≥ the true minimum; it must never beat the reported value
      expect(best).toBeGreaterThan(d - 1e-3);
      worst = Math.max(worst, best - d);
      // whole human (not just the arm) is never closer than the reported hand distance
      const whole = minPartDistance(v.human.parts, v.robot.parts)!;
      expect(whole.distance).toBeGreaterThan(d - 1e-6);
    }
    report.push(`distance: analytic value never beaten by 28k surface samples per frame; best sample within ${worst.toFixed(3)} mm`);
  });

  it('occupancy: all material is covered by a cell, and every cell contains material', () => {
    engine.seek(420);
    const v = engine.view;
    const tip = v.human.fingertip;
    let inside = 0, uncovered = 0;
    for (let n = 0; n < 60000; n++) {
      const x = tip.x + (rnd() * 2 - 1) * 60, y = tip.y + (rnd() * 2 - 1) * 60, z = tip.z + (rnd() * 2 - 1) * 60;
      if (union(v.parts, x, y, z) < 0) {
        inside++;
        if (!findActiveCellAt({ cells: v.cells } as never, { x, y, z })) uncovered++;
      }
    }
    let empty = 0, checked = 0;
    for (const c of v.cells.values()) {
      if (c.level === 0 || checked > 4000) continue;
      checked++;
      const b = cellBounds(unpackKey(c.key), c.level);
      const w = LEVEL_RESOLUTION_MM[c.level];
      let hit = false;
      const N = 7;
      for (let a = 0; a <= N && !hit; a++) for (let bb = 0; bb <= N && !hit; bb++) for (let cc = 0; cc <= N && !hit; cc++) {
        if (union(v.parts, b.min.x + (a / N) * w, b.min.y + (bb / N) * w, b.min.z + (cc / N) * w) <= 0) hit = true;
      }
      if (!hit) empty++;
    }
    report.push(`occupancy: ${uncovered}/${inside} material sample points not covered by a cell; ${empty}/${checked} cells with no material found on an 8³ grid`);
    expect(uncovered / inside).toBeLessThan(0.002);
    expect(empty / checked).toBeLessThan(0.02);
  });

  it('fill: displayed material fill matches brute-force sampling', () => {
    engine.seek(420);
    const v = engine.view;
    const byLevel = new Map<number, ActiveCell[]>();
    for (const c of v.cells.values()) if (c.fill < 1) (byLevel.get(c.level) ?? byLevel.set(c.level, []).get(c.level)!).push(c);
    for (const [level, cells] of [...byLevel].sort((a, b) => a[0] - b[0])) {
      let sum = 0, max = 0, fastSum = 0;
      const pick = cells.filter((_, n) => n % Math.ceil(cells.length / 150) === 0);
      for (const c of pick) {
        const b = cellBounds(unpackKey(c.key), c.level);
        const w = LEVEL_RESOLUTION_MM[c.level];
        const N = 20;
        let inC = 0;
        for (let a = 0; a < N; a++) for (let bb = 0; bb < N; bb++) for (let cc = 0; cc < N; cc++) {
          if (union(v.parts, b.min.x + ((a + 0.5) / N) * w, b.min.y + ((bb + 0.5) / N) * w, b.min.z + ((cc + 0.5) / N) * w) <= 0) inC++;
        }
        const truth = inC / N ** 3;
        const err = Math.abs(materialFill(c, v.parts) - truth);
        sum += err; max = Math.max(max, err); fastSum += Math.abs(c.fill - truth);
      }
      report.push(`fill L${level} (${LEVEL_RESOLUTION_MM[level as 0]} mm, ${pick.length} cells): displayed mean error ${(sum / pick.length * 100).toFixed(2)}%, max ${(max * 100).toFixed(1)}%; fast estimate mean error ${(fastSum / pick.length * 100).toFixed(2)}%`);
      expect(sum / pick.length).toBeLessThan(0.03);
    }
  });

  it('coordinates: indices, centres and the tracked fingertip cell are consistent', () => {
    for (const f of [0, 300, 420, 492]) {
      engine.seek(f);
      engine.setSelection({ kind: 'fingertip' });
      const v = engine.view;
      const cell = fingertipCell(v.cells, v.human)!;
      const u = unpackKey(cell.key);
      const w = LEVEL_RESOLUTION_MM[u.level];
      const c = keyCenter(cell.key);
      expect(c.x).toBeCloseTo((u.i + 0.5) * w, 9);
      // the fingertip surface point is inside or on the tracked cell (within the probe depth)
      const b = cellBounds(u, u.level);
      const t = v.human.fingertip;
      const out = Math.max(b.min.x - t.x, t.x - b.max.x, b.min.y - t.y, t.y - b.max.y, b.min.z - t.z, t.z - b.max.z);
      expect(out).toBeLessThan(5.01);
      const d = inspect(engine);
      expect([d.spatial.i, d.spatial.j, d.spatial.k]).toEqual([u.i, u.j, u.k]);
      expect(d.proximity.distance).toBeCloseTo(v.record.proximity.distanceMm, 6);
    }
    report.push('coordinates: cell index ↔ world centre ↔ inspector agree at all checked frames');
  });

  it('temporal: timestamps, velocity, level counts and cell entry/exit times match the recorded history', () => {
    for (const f of [1, 200, 420, 600]) {
      const r = engine.store.frame(f), p = engine.store.frame(f - 1);
      expect(r.tNs).toBe(frameToNs(f));
      expect(r.velocity.x).toBeCloseTo((r.fingertip.x - p.fingertip.x) * 60, 9);
      const counts = [0, 0, 0, 0, 0, 0];
      for (const c of engine.store.cellsAt(f).values()) counts[c.level]++;
      expect(counts).toEqual([...r.counts]);
    }
    const key = engine.store.frame(420).fingertipCellKey!;
    const iv = engine.store.cellInterval(key, 420);
    expect(iv.entry).not.toBeNull();
    expect(engine.store.cellsAt(iv.entry!).has(key)).toBe(true);
    if (iv.entry! > 0) expect(engine.store.cellsAt(iv.entry! - 1).has(key)).toBe(false);
    if (iv.exit !== null) {
      expect(engine.store.cellsAt(iv.exit - 1).has(key)).toBe(true);
      expect(engine.store.cellsAt(iv.exit).has(key)).toBe(false);
    }
    report.push(`temporal: timestamps, velocity, per-level counts and entry/exit (f${iv.entry}→f${iv.exit}) verified against reconstructed history`);
    console.log('\nAUDIT\n' + report.join('\n'));
  });
});
