import type { Vec3 } from '../spatial/types';

/**
 * Mutable presentation parameters animated by sequences (intro, conversion, presentation) and read in
 * render loops. Kept outside React so animation never triggers re-renders.
 */
export const fx = {
  /** Body mesh opacity multiplier. */
  meshOpacity: 1,
  /** Wireframe overlay of the hand during conversion. */
  wireOpacity: 0,
  /** Grid lattice around the hand during conversion. */
  handGridOpacity: 0,
  /** Fraction (0..1) of cells revealed by distance from `revealOrigin`; 1 = all. */
  cellReveal: 1,
  revealOrigin: null as Vec3 | null,
  revealRadius: 1500,
  /** Intro silhouette style 0..1 and intro grid visibility. */
  silhouette: 0,
  introGrid: 0,
  introCube: 0,
  /** Highlight intensity of the selected group. */
  highlight: 1,
  /** Increments whenever cell visibility parameters change (forces instance rebuild). */
  revision: 0,
};

interface Tween {
  key: keyof typeof fx;
  from: number;
  to: number;
  start: number;
  duration: number;
}

const tweens: Tween[] = [];
let clock = 0;

export function tween(key: 'meshOpacity' | 'wireOpacity' | 'handGridOpacity' | 'cellReveal' | 'silhouette' | 'introGrid' | 'introCube' | 'highlight', to: number, durationSec: number, delaySec = 0): void {
  for (let n = tweens.length - 1; n >= 0; n--) if (tweens[n].key === key) tweens.splice(n, 1);
  tweens.push({ key, from: NaN, to, start: clock + delaySec, duration: Math.max(1e-3, durationSec) });
}

export function setFx<K extends keyof typeof fx>(key: K, value: (typeof fx)[K]): void {
  for (let n = tweens.length - 1; n >= 0; n--) if (tweens[n].key === key) tweens.splice(n, 1);
  fx[key] = value;
  fx.revision++;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function stepFx(dt: number): void {
  clock += dt;
  for (let n = tweens.length - 1; n >= 0; n--) {
    const tw = tweens[n];
    if (clock < tw.start) continue;
    const rec = fx as unknown as Record<string, number>;
    if (Number.isNaN(tw.from)) tw.from = rec[tw.key];
    const t = Math.min(1, (clock - tw.start) / tw.duration);
    rec[tw.key] = tw.from + (tw.to - tw.from) * ease(t);
    fx.revision++;
    if (t >= 1) tweens.splice(n, 1);
  }
}

export function resetFx(): void {
  tweens.length = 0;
  Object.assign(fx, { meshOpacity: 1, wireOpacity: 0, handGridOpacity: 0, cellReveal: 1, revealOrigin: null, silhouette: 0, introGrid: 0, introCube: 0, highlight: 1 });
  fx.revision++;
}
