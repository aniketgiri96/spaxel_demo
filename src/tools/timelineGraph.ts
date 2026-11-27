/**
 * Timeline graph scales. Distance uses a square-root axis so the last millimetres before contact —
 * where the 20 / 10 / 0 mm thresholds sit — get most of the vertical space.
 */

export const GRAPH_MAX_MM = 225;
export const GRAPH_BANDS_MM: readonly number[] = [100, 50, 20, 10];

export function distanceToY(distanceMm: number, height: number, maxMm: number = GRAPH_MAX_MM): number {
  const d = Math.min(maxMm, Math.max(0, distanceMm));
  return height - Math.sqrt(d / maxMm) * height;
}

export function yToDistance(y: number, height: number, maxMm: number = GRAPH_MAX_MM): number {
  const t = Math.min(1, Math.max(0, (height - y) / height));
  return t * t * maxMm;
}

/** Frame under a pointer at `x` pixels along a track `width` pixels wide. */
export function frameAtX(x: number, width: number, totalFrames: number): number {
  const t = Math.min(1, Math.max(0, x / Math.max(1, width)));
  return Math.round(t * totalFrames);
}
