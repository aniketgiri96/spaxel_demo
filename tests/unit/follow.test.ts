import { describe, expect, it } from 'vitest';
import { SpaxelEngine } from '../../src/simulation/engine';
import { FOLLOW_GAP_MM, FOLLOW_SETTLED_S } from '../../src/simulation/scenarios';
import { DIGIT_RADIUS_MM, ROBOT_DIGIT_ID, buildRobotPose } from '../../src/simulation/robot';
import { minPartDistance } from '../../src/geometry/distance';
import { sub } from '../../src/geometry/vec';

describe('robot hand follows the fingertip', () => {
  const e = new SpaxelEngine('follow');
  e.seek(e.lastFrame);
  const frames = e.store.range(0, e.lastFrame);
  const settled = frames.filter((r) => r.frameId >= FOLLOW_SETTLED_S * 60);

  it('holds the digit exactly 10 mm from the fingertip once it has closed in', () => {
    // Arrange / Act: the whole run is recorded above. Assert: the gap is the commanded one on every settled frame.
    expect(FOLLOW_GAP_MM).toBe(10);
    expect(settled.length).toBeGreaterThan(300);
    for (const r of settled) {
      expect(r.proximity.distanceMm).toBeCloseTo(FOLLOW_GAP_MM, 3);
      expect(r.proximity.humanPartId).toBe('human.hand.r.index.distal');
      expect(r.proximity.robotPartId).toBe(ROBOT_DIGIT_ID);
    }
  });

  it('moves the digit along the same path as the fingertip', () => {
    for (let n = 1; n < settled.length; n++) {
      const human = sub(settled[n].fingertip, settled[n - 1].fingertip);
      const robot = sub(settled[n].robot.reach!.tip, settled[n - 1].robot.reach!.tip);
      expect(robot.x).toBeCloseTo(human.x, 6);
      expect(robot.y).toBeCloseTo(human.y, 6);
      expect(robot.z).toBeCloseTo(human.z, 6);
    }
    // the fingertip really travels, in all three axes
    for (const axis of ['x', 'y', 'z'] as const) {
      const values = settled.map((r) => r.fingertip[axis]);
      expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(50);
    }
    // the digit's end sits one gap plus its own radius beyond the fingertip
    const offset = sub(settled[0].robot.reach!.tip, settled[0].fingertip);
    expect(Math.hypot(offset.x, offset.y, offset.z)).toBeCloseTo(FOLLOW_GAP_MM + DIGIT_RADIUS_MM, 6);
  });

  it('never comes closer than the gap, including while the arm is being raised', () => {
    for (const r of frames) expect(r.proximity.distanceMm).toBeGreaterThan(FOLLOW_GAP_MM - 0.01);
  });

  it('keeps the arm clear of the robot\'s own body while it follows', () => {
    for (const r of settled.filter((x) => x.frameId % 10 === 0)) {
      const parts = buildRobotPose(r.robot).parts;
      const arm = parts.filter((p) => /^robot\.(forearm|wrist|hand)\.l/.test(p.id));
      const body = parts.filter((p) => /^robot\.(torso|chest|waist|pelvis|neck|head)$/.test(p.id));
      expect(minPartDistance(arm, body)!.distance).toBeGreaterThan(0);
    }
  });
});
