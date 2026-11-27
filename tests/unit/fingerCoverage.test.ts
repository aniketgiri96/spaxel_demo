import { describe, expect, it } from 'vitest';
import { SpaxelEngine } from '../../src/simulation/engine';
import { findActiveCellAt } from '../../src/occupancy/occupancyEngine';
import { closestPointOnShape, sdf, shapeAabb } from '../../src/geometry/primitives';
import type { Part } from '../../src/geometry/primitives';
import { addScaled, normalize, sub, v3 } from '../../src/geometry/vec';
import type { Vec3 } from '../../src/spatial/types';
import { TOUCH_START_S } from '../../src/simulation/scenarios';

const SAMPLE_STEP_MM = 1.7;
const PAD_MM = 6;
const MAX_GRAZED_FRACTION = 0.001;

/** Points a given depth beneath the visible skin of one part (skipping where another part covers it). */
function skinPoints(part: Part, all: readonly Part[], depth: number): Vec3[] {
  const bb = shapeAabb(part.shape);
  const out: Vec3[] = [];
  for (let x = bb.min.x - PAD_MM; x <= bb.max.x + PAD_MM; x += SAMPLE_STEP_MM)
    for (let y = bb.min.y - PAD_MM; y <= bb.max.y + PAD_MM; y += SAMPLE_STEP_MM)
      for (let z = bb.min.z - PAD_MM; z <= bb.max.z + PAD_MM; z += SAMPLE_STEP_MM) {
        const p = v3(x, y, z);
        const d = sdf(part.shape, p);
        if (d < 0.5 || d > PAD_MM) continue;
        const s = closestPointOnShape(part.shape, p);
        if (all.some((o) => o !== part && sdf(o.shape, s) < depth)) continue;
        out.push(addScaled(s, normalize(sub(p, s)), -depth));
      }
  return out;
}

/** For every part matching `pick`: how many skin points have no cell, and how many sit in a cell coarser than 2 mm. */
function coverage(engine: SpaxelEngine, pick: (p: Part) => boolean, depth = 1) {
  const v = engine.view;
  const snap = { cells: v.cells } as Parameters<typeof findActiveCellAt>[0];
  return v.parts.filter(pick).map((part) => {
    let missing = 0, coarse = 0, total = 0;
    for (const q of skinPoints(part, v.parts, depth)) {
      total++;
      const cell = findActiveCellAt(snap, q);
      if (!cell) missing++;
      else if (cell.level < 2) coarse++;
    }
    return { id: part.id, total, missing, coarse };
  });
}

const isIndexFinger = (p: Part) => p.group === 'finger:index';
const isRightHand = (p: Part) => p.id.startsWith('human.hand.r') || p.id === 'human.palm.r';
const isRobotDigit = (p: Part) => p.id === 'robot.hand.l.f0';
const touchFrame = (afterSec: number) => Math.round((TOUCH_START_S + afterSec) * 60);

describe('finger spaxel coverage', () => {
  const engine = new SpaxelEngine('shared');
  engine.seek(engine.lastFrame);

  it('leaves no hole in the skin of the right hand', () => {
    for (const f of [0, touchFrame(3), touchFrame(5.6)]) {
      engine.seek(f);
      for (const depth of [1, 2.5]) {
        // A 10 mm cell that only grazes the skin at a corner holds under 0.2 % material and is correctly left empty,
        // so a few isolated sample points may have no cell; a real hole would lose far more than 1 point in 1000.
        const holes = coverage(engine, isRightHand, depth).filter((r) => r.missing > r.total * MAX_GRAZED_FRACTION);
        expect(holes).toEqual([]);
      }
    }
  });

  it('resolves the whole index finger at 2 mm, from knuckle to tip', () => {
    for (const f of [0, 300, touchFrame(3), touchFrame(5.6), engine.lastFrame]) {
      engine.seek(f);
      const rows = coverage(engine, isIndexFinger);
      expect(rows).toHaveLength(3);
      for (const r of rows) {
        expect(r.total).toBeGreaterThan(500);
        expect({ id: r.id, frame: f, missing: r.missing, coarse: r.coarse }).toEqual({ id: r.id, frame: f, missing: 0, coarse: 0 });
      }
    }
  });

  it('resolves the whole robot digit at 2 mm while it reaches', () => {
    for (const f of [touchFrame(2.5), touchFrame(3.5), touchFrame(5.6)]) {
      engine.seek(f);
      const [r] = coverage(engine, isRobotDigit);
      expect(r.total).toBeGreaterThan(500);
      expect({ frame: f, missing: r.missing, coarse: r.coarse }).toEqual({ frame: f, missing: 0, coarse: 0 });
    }
  });
});
