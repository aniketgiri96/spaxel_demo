import type { ProximityState, SpatialEventType } from '../spatial/types';
import type { Part } from '../geometry/primitives';
import { minPartDistance } from '../geometry/distance';
import type { Vec3 } from '../spatial/types';

/** Proximity bands from the specification; each value is the band's upper bound in mm. */
export const PROXIMITY_ORDER: readonly ProximityState[] = ['separated', 'approaching', 'interaction', 'near', 'critical', 'contact'];
export const PROXIMITY_UPPER_MM: Readonly<Record<ProximityState, number>> = {
  separated: Infinity,
  approaching: 100,
  interaction: 50,
  near: 20,
  critical: 10,
  contact: 0,
};
export const PROXIMITY_LABEL: Readonly<Record<ProximityState, string>> = {
  separated: 'Separated',
  approaching: 'Approaching',
  interaction: 'Interaction region',
  near: 'Near robot',
  critical: 'Critical proximity',
  contact: 'Geometric contact candidate',
};
const ENTER_EVENT: Readonly<Record<ProximityState, SpatialEventType>> = {
  separated: 'SEPARATED',
  approaching: 'APPROACHING',
  interaction: 'INTERACTION_REGION',
  near: 'NEAR_ROBOT',
  critical: 'CRITICAL_PROXIMITY',
  contact: 'CONTACT_CANDIDATE',
};
/** Thresholds are compared with a small numeric tolerance so solved distances land exactly on their frame. */
const TOLERANCE_MM = 1e-3;
export const PROXIMITY_HYSTERESIS_MM = 1.5;

const rank = (s: ProximityState): number => PROXIMITY_ORDER.indexOf(s);

export function rawProximityState(d: number): ProximityState {
  for (let n = PROXIMITY_ORDER.length - 1; n > 0; n--) {
    const s = PROXIMITY_ORDER[n];
    if (d <= PROXIMITY_UPPER_MM[s] + TOLERANCE_MM) return s;
  }
  return 'separated';
}

/** Becomes closer immediately; becomes farther only after exceeding the band bound plus hysteresis. */
export function stepProximityState(prev: ProximityState, d: number): ProximityState {
  const raw = rawProximityState(d);
  if (rank(raw) >= rank(prev)) return raw;
  let cur = rank(prev);
  while (cur > rank(raw) && d > PROXIMITY_UPPER_MM[PROXIMITY_ORDER[cur]] + PROXIMITY_HYSTERESIS_MM) cur--;
  return PROXIMITY_ORDER[cur];
}

/** Event types for a state transition (one per band crossed when approaching). */
export function transitionEvents(prev: ProximityState | null, next: ProximityState): SpatialEventType[] {
  if (prev === null) return [ENTER_EVENT[next]];
  const a = rank(prev), b = rank(next);
  if (b > a) return PROXIMITY_ORDER.slice(a + 1, b + 1).map((s) => ENTER_EVENT[s]);
  if (b < a && next === 'separated') return ['SEPARATED'];
  return [];
}

export interface ProximityResult {
  readonly distanceMm: number;
  readonly humanPoint: Vec3;
  readonly robotPoint: Vec3;
  readonly humanPartId: string;
  readonly robotPartId: string;
}

const INTERACTING_GROUPS = /^(hand|arm|finger:)/;

export function interactingHumanParts(parts: readonly Part[]): Part[] {
  return parts.filter((p) => INTERACTING_GROUPS.test(p.group));
}

/** Signed surface distance (negative = interpenetration depth). Used to solve the exact contact pose. */
export function signedDistance(humanParts: readonly Part[], robotParts: readonly Part[]): number {
  const r = minPartDistance(interactingHumanParts(humanParts), robotParts);
  if (!r) throw new Error('Proximity requires at least one human and one robot part');
  return r.distance;
}

export function computeProximity(humanParts: readonly Part[], robotParts: readonly Part[]): ProximityResult {
  const r = minPartDistance(interactingHumanParts(humanParts), robotParts);
  if (!r) throw new Error('Proximity requires at least one human and one robot part');
  return {
    distanceMm: Math.max(0, r.distance),
    humanPoint: r.pointA,
    robotPoint: r.pointB,
    humanPartId: r.partA.id,
    robotPartId: r.partB.id,
  };
}
