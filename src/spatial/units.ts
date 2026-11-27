import type { Level } from './types';

export const NS_PER_SEC = 1_000_000_000;
export const NS_PER_MS = 1_000_000;

/** Physical edge length of a spaxel at each hierarchy level, in millimetres. */
export const LEVEL_RESOLUTION_MM: Readonly<Record<Level, number>> = { 0: 50, 1: 10, 2: 2, 3: 0.4, 4: 0.08, 5: 0.016 };
export const LEVELS: readonly Level[] = [0, 1, 2, 3, 4, 5];
export const MAX_LEVEL: Level = 5;
/** Finest → coarsest, for point lookups. */
export const LEVELS_DESC: readonly Level[] = [5, 4, 3, 2, 1, 0];

/** Human-readable resolution, e.g. "50 mm", "0.4 mm", "80 µm". */
export function formatResolution(level: Level): string {
  const r = LEVEL_RESOLUTION_MM[level];
  return r >= 1 ? `${r} mm` : r >= 0.1 ? `${r} mm` : `${Math.round(r * 1000)} µm`;
}

/** Decimal places that keep displayed coordinates meaningful at a level's resolution. */
export function coordinateDigits(level: Level): number {
  return level <= 2 ? 1 : level === 3 ? 2 : 3;
}
/** Children per axis between consecutive levels (50/10 = 10/2 = 5). */
export const BRANCHING = 5;
export const CHILDREN_PER_CELL = BRANCHING ** 3;

export const SIM_HZ = 60;
export const FRAME_SEC = 1 / SIM_HZ;

/** Exact nanosecond timestamp of a simulation frame (rounded per frame, so frame 180 = 3.000 s exactly). */
export function frameToNs(frame: number): number {
  return Math.round((frame * NS_PER_SEC) / SIM_HZ);
}

export function nsToFrame(ns: number): number {
  return Math.floor((ns * SIM_HZ) / NS_PER_SEC + 1e-6);
}

export function nsToSeconds(ns: number): number {
  return ns / NS_PER_SEC;
}

/** Formats simulation time as mm:ss.mmm */
export function formatTimestamp(ns: number): string {
  const totalMs = Math.max(0, Math.round(ns / NS_PER_MS));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
