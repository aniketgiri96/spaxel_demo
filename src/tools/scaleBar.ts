/** Scale-bar maths: how much physical space one screen pixel covers at the viewer's focus distance. */

export function mmPerPixel(fovDeg: number, distanceMm: number, viewportHeightPx: number): number {
  return (2 * distanceMm * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewportHeightPx);
}

export interface NiceScale {
  readonly lengthMm: number;
  readonly widthPx: number;
}

const NICE_STEPS = [5, 2, 1] as const;

/** Largest 1-2-5 length whose bar is no wider than the target width. */
export function niceScale(mmPerPx: number, targetPx: number): NiceScale {
  const raw = mmPerPx * targetPx;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = NICE_STEPS.find((s) => s * pow <= raw) ?? 1;
  const lengthMm = step * pow;
  return { lengthMm, widthPx: lengthMm / mmPerPx };
}

/** On-screen edge length of a cell, in pixels. */
export function cellPixels(resolutionMm: number, mmPerPx: number): number {
  return resolutionMm / mmPerPx;
}
