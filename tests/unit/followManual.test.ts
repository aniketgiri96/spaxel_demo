import { describe, expect, it } from 'vitest';
import { SpaxelEngine } from '../../src/simulation/engine';
import { FOLLOW_GAP_MM, FOLLOW_SETTLED_S } from '../../src/simulation/scenarios';
import { ROBOT_DIGIT_ID } from '../../src/simulation/robot';
import { minPartDistance } from '../../src/geometry/distance';
import { sub } from '../../src/geometry/vec';

/** A frame shortly after the digit has closed in to the gap (recording only this far keeps the test light). */
const SETTLED_FRAME = FOLLOW_SETTLED_S * 60 + 20;

describe('manual control keeps the robot following', () => {
  const run = (e: SpaxelEngine, frames: number) => { for (let n = 0; n < frames; n++) e.update(1 / 60); };
  const armToBody = (e: SpaxelEngine) => {
    const parts = e.view.robot.parts;
    return minPartDistance(parts.filter((p) => /^robot\.(forearm|wrist|hand)\.l/.test(p.id)), parts.filter((p) => /^robot\.(torso|chest|waist|pelvis|neck|head)$/.test(p.id)))!.distance;
  };

  it('holds 10 mm and copies the motion while the fingertip is jogged by hand', () => {
    const e = new SpaxelEngine('follow');
    e.seek(SETTLED_FRAME);
    const start = e.view.human.fingertip;
    const digitStart = e.view.record.robot.reach!.tip;

    e.setManualTarget({ x: start.x - 40, y: start.y + 30, z: start.z + 25 });
    run(e, 120);

    expect(e.scenario.id).toBe('manual');
    const moved = sub(e.view.human.fingertip, start);
    expect(Math.hypot(moved.x, moved.y, moved.z)).toBeGreaterThan(50);
    const digitMoved = sub(e.view.record.robot.reach!.tip, digitStart);
    expect(digitMoved.x).toBeCloseTo(moved.x, 6);
    expect(digitMoved.y).toBeCloseTo(moved.y, 6);
    expect(digitMoved.z).toBeCloseTo(moved.z, 6);
    for (const r of e.store.range(0, e.store.length - 1)) {
      expect(r.proximity.distanceMm).toBeCloseTo(FOLLOW_GAP_MM, 3);
      expect(r.proximity.robotPartId).toBe(ROBOT_DIGIT_ID);
    }
  });

  it('finishes closing in to 10 mm when manual control starts while the arm is still coming up', () => {
    const e = new SpaxelEngine('follow');
    e.seek(30);
    const start = e.view.human.fingertip;

    e.setManualTarget({ x: start.x, y: start.y + 20, z: start.z });
    run(e, 360);

    expect(e.view.record.robot.reach!.blend).toBe(1);
    expect(e.view.record.proximity.distanceMm).toBeCloseTo(FOLLOW_GAP_MM, 3);
    for (const r of e.store.range(0, e.store.length - 1)) expect(r.proximity.distanceMm).toBeGreaterThan(FOLLOW_GAP_MM - 0.01);
  });

  it('stops the fingertip before the robot hand would be pushed into its own body', () => {
    const e = new SpaxelEngine('follow');
    e.seek(SETTLED_FRAME);
    const start = e.view.human.fingertip;

    e.setManualTarget({ x: start.x + 400, y: start.y, z: start.z - 60 });
    run(e, 300);

    expect(e.view.human.fingertip.x).toBeGreaterThan(start.x + 20);
    expect(e.view.human.fingertip.x).toBeLessThan(start.x + 400);
    expect(e.view.record.proximity.distanceMm).toBeCloseTo(FOLLOW_GAP_MM, 3);
    expect(armToBody(e)).toBeGreaterThan(0);
  });

  it('leaves the robot arm down when manual control starts from another scenario', () => {
    const e = new SpaxelEngine('trajectory');
    const start = e.view.human.fingertip;

    e.setManualTarget({ x: start.x + 20, y: start.y, z: start.z });
    run(e, 60);

    expect(e.view.record.robot.reach).toBeUndefined();
  });
});
