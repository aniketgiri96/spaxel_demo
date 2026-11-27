import { describe, expect, it } from 'vitest';
import { createScenario, standingRobot, TRAJECTORY_POINTS, TRAJECTORY_ROBOT_CLEARANCE_MM } from '../../src/simulation/scenarios';
import { HOME_POSE, contactRootX, distanceFor } from '../../src/simulation/approach';
import { buildHumanPose, HOME_TIP, POINTING_CURLS, solveArmIk, SHOULDER_R } from '../../src/simulation/human';
import { buildRobotPose, ROBOT_HOME_X } from '../../src/simulation/robot';
import { closedCatmullRom, monotoneCubic } from '../../src/simulation/curves';
import { distance } from '../../src/geometry/vec';
import { NS_PER_SEC } from '../../src/spatial/units';

describe('human model', () => {
  it('places the index fingertip exactly on the requested target', () => {
    const target = { x: 100, y: 1380, z: 120 };
    const pose = buildHumanPose({ anchor: 'tip', point: target, curls: POINTING_CURLS });
    expect(distance(pose.fingertip, target)).toBeLessThan(1e-6);
    expect(pose.reachable).toBe(true);
  });
  it('holds the hand out level with the top of the shoulder in the resting pose', () => {
    const SHOULDER_TOP_MM = 58;
    const pose = buildHumanPose(HOME_POSE);
    expect(pose.reachable).toBe(true);
    expect(pose.fingertip.y).toBeCloseTo(SHOULDER_R.y + SHOULDER_TOP_MM, 6);
    // the whole hand is above the shoulder joint, not below it
    expect(pose.wrist.y).toBeGreaterThan(SHOULDER_R.y + SHOULDER_TOP_MM - 15);
    expect(pose.fingertipDir.x).toBeGreaterThan(0.99);
  });
  it('keeps upper arm and forearm lengths constant under IK', () => {
    const ik = solveArmIk(SHOULDER_R, { x: 0, y: 1300, z: 150 });
    expect(distance(SHOULDER_R, ik.elbow)).toBeCloseTo(300, 6);
    expect(distance(ik.elbow, ik.wrist)).toBeCloseTo(265, 6);
  });
  it('reports unreachable targets', () => {
    expect(buildHumanPose({ anchor: 'tip', point: { x: 900, y: 1200, z: 0 }, curls: POINTING_CURLS }).reachable).toBe(false);
  });
  it('has five fingers with three phalanges each plus a palm', () => {
    const pose = buildHumanPose(HOME_POSE);
    expect(pose.parts.filter((p) => p.group.startsWith('finger:'))).toHaveLength(15);
    expect(pose.parts.some((p) => p.group === 'hand')).toBe(true);
  });
});

describe('walking robot', () => {
  it('translates the whole robot with its root and leaves the standing pose untouched', () => {
    const home = buildRobotPose({ lookAt: HOME_TIP });
    const far = buildRobotPose({ lookAt: HOME_TIP, rootX: ROBOT_HOME_X + 1000 });
    const torso = (r: typeof home) => r.parts.find((p) => p.id === 'robot.torso')!.shape;
    const a = torso(home), b = torso(far);
    expect(a.kind === 'box' && b.kind === 'box' && b.center.x - a.center.x).toBeCloseTo(1000, 9);
    expect(far.parts).toHaveLength(home.parts.length);
  });
  it('swings the legs in opposite directions and keeps limb lengths', () => {
    const r = buildRobotPose({ lookAt: HOME_TIP, gaitPhase: Math.PI / 2, legAmp: 0.36 });
    const thigh = (side: string) => { const s = r.parts.find((p) => p.id === `robot.thigh.${side}`)!.shape; if (s.kind !== 'capsule') throw new Error('capsule'); return s; };
    const kneeR = thigh('r').a, kneeL = thigh('l').a;
    expect(kneeR.x).toBeLessThan(ROBOT_HOME_X - 100);
    expect(kneeL.x).toBeGreaterThan(ROBOT_HOME_X + 100);
    expect(distance(thigh('r').a, thigh('r').b)).toBeCloseTo(Math.hypot(405, 5.5), 0);
  });
  it('feet never sink far below the floor while walking', () => {
    for (let ph = 0; ph < Math.PI * 2; ph += 0.2) {
      const r = buildRobotPose({ lookAt: HOME_TIP, gaitPhase: ph, legAmp: 0.36 });
      for (const side of ['r', 'l']) {
        const s = r.parts.find((p) => p.id === `robot.foot.${side}`)!.shape;
        if (s.kind === 'box') expect(s.center.y - s.half.y).toBeGreaterThan(-12);
      }
    }
  });
});

describe('approach scenario', () => {
  const sc = createScenario('approach');
  const at = (t: number) => distanceFor(sc.poseAt!(t * NS_PER_SEC), sc.robotAt!(t * NS_PER_SEC));
  it('contact root position gives exactly zero clearance', () => {
    expect(distanceFor(HOME_POSE, { rootX: contactRootX() })).toBeLessThan(1e-6);
    expect(distanceFor(HOME_POSE, { rootX: contactRootX() + 0.01 })).toBeCloseTo(0.01, 6);
  });
  it('the robot starts far away and every proximity threshold lands on its keyframe', () => {
    expect(at(0)).toBeGreaterThan(1200);
    for (const [t, d] of [[2.2, 200], [3.0, 100], [4.6, 50], [6.0, 20], [7.0, 10]] as const) expect(at(t)).toBeCloseTo(d, 3);
    expect(at(8.2)).toBeLessThan(1e-3);
    expect(at(13)).toBeCloseTo(200, 3);
  });
  it('distance never increases while the robot approaches', () => {
    let prev = Infinity;
    for (let t = 0.4; t <= 8.2; t += 1 / 60) {
      const d = at(t);
      expect(d).toBeLessThanOrEqual(prev + 1e-6);
      prev = d;
    }
  });
  it('the human does not move', () => {
    expect(sc.poseAt!(0)).toEqual(sc.poseAt!(7 * NS_PER_SEC));
  });
});

describe('trajectory', () => {
  it('stays reachable and never penetrates the robot', () => {
    const path = closedCatmullRom(TRAJECTORY_POINTS);
    let min = Infinity;
    for (let n = 0; n < 200; n++) {
      const tip = path(n / 200);
      const input = { anchor: 'tip' as const, point: tip, curls: POINTING_CURLS };
      expect(buildHumanPose(input).reachable).toBe(true);
      min = Math.min(min, distanceFor(input, standingRobot(TRAJECTORY_ROBOT_CLEARANCE_MM)));
    }
    expect(min).toBeGreaterThan(3);
    expect(min).toBeLessThan(60);
  });
});

describe('curves', () => {
  it('monotone cubic hits keys and does not overshoot', () => {
    const f = monotoneCubic([[0, 200], [1, 100], [2, 0], [3, 0]]);
    expect(f(1)).toBe(100);
    for (let x = 0; x <= 3; x += 0.01) {
      expect(f(x)).toBeGreaterThanOrEqual(-1e-9);
      expect(f(x)).toBeLessThanOrEqual(200 + 1e-9);
    }
  });
});
