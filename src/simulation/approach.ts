import { POINTING_CURLS, HOME_TIP, buildHumanPose } from './human';
import { ROBOT_HOME_X, buildRobotPose } from './robot';
import type { RobotPoseInput } from './robot';
import { computeProximity, signedDistance } from '../temporal/proximity';
import type { HumanPoseInput } from './human';

/**
 * Geometry of the main scenario: the human holds the index finger out at shoulder height and the robot
 * walks up to it. `contactRootX` is the robot root position at which its surface just touches the finger.
 */

export const HOME_POSE: HumanPoseInput = { anchor: 'tip', point: HOME_TIP, curls: POINTING_CURLS };

/** True surface distance for a human pose and a robot pose. */
export function distanceFor(human: HumanPoseInput, robot: Omit<RobotPoseInput, 'lookAt'> = {}): number {
  const h = buildHumanPose(human);
  return computeProximity(h.parts, buildRobotPose({ lookAt: h.fingertip, ...robot }).parts).distanceMm;
}

let contactCache: number | null = null;

/** Robot root X at which the standing robot's surface is exactly 0 mm from the home fingertip (bisection on the signed distance). */
export function contactRootX(): number {
  if (contactCache !== null) return contactCache;
  const h = buildHumanPose(HOME_POSE);
  const signed = (rootX: number) => signedDistance(h.parts, buildRobotPose({ lookAt: h.fingertip, rootX }).parts);
  let lo = HOME_TIP.x, hi = ROBOT_HOME_X + 600;
  for (let it = 0; it < 60; it++) {
    const mid = (lo + hi) / 2;
    if (signed(mid) > 0) hi = mid;
    else lo = mid;
  }
  contactCache = hi;
  return hi;
}
