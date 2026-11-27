import { create } from 'zustand';
import type { Level, Vec3 } from '../spatial/types';
import type { ToolId } from '../tools/shortcuts';

/** One end of a measurement: an exact surface / face point, or a cell centre when snapped. */
export interface Anchor {
  readonly point: Vec3;
  readonly key: number | null;
  readonly snapped: boolean;
}

export interface Measurement {
  readonly id: number;
  readonly a: Anchor;
  readonly b: Anchor;
}

export const JOG_STEPS_MM: readonly number[] = [0.01, 0.1, 1, 10];
const DEFAULT_JOG_STEP_MM = 1;
const MAX_MEASUREMENTS = 12;

interface ToolState {
  readonly tool: ToolId;
  /** First anchor of a measurement in progress. */
  readonly pending: Anchor | null;
  readonly measurements: readonly Measurement[];
  /** When set, only cells of this grid level are drawn. */
  readonly isolateLevel: Level | null;
  readonly jogStep: number;
  readonly helpOpen: boolean;
  setTool: (tool: ToolId) => void;
  addAnchor: (anchor: Anchor) => void;
  removeMeasurement: (id: number) => void;
  clearMeasurements: () => void;
  cancelPending: () => void;
  setIsolateLevel: (level: Level | null) => void;
  setJogStep: (step: number) => void;
  toggleHelp: () => void;
}

let nextMeasurementId = 1;

export const useTools = create<ToolState>((set) => ({
  tool: 'select',
  pending: null,
  measurements: [],
  isolateLevel: null,
  jogStep: DEFAULT_JOG_STEP_MM,
  helpOpen: false,
  setTool: (tool) => set({ tool, pending: null }),
  addAnchor: (anchor) => set((s) => {
    if (!s.pending) return { pending: anchor };
    const next: Measurement = { id: nextMeasurementId++, a: s.pending, b: anchor };
    return { pending: null, measurements: [...s.measurements, next].slice(-MAX_MEASUREMENTS) };
  }),
  removeMeasurement: (id) => set((s) => ({ measurements: s.measurements.filter((m) => m.id !== id) })),
  clearMeasurements: () => set({ measurements: [], pending: null }),
  cancelPending: () => set({ pending: null }),
  setIsolateLevel: (level) => set({ isolateLevel: level }),
  setJogStep: (step) => set({ jogStep: step }),
  toggleHelp: () => set((s) => ({ helpOpen: !s.helpOpen })),
}));

/**
 * Per-frame pointer state written by the scene and read by overlays. Kept outside React (like `fx`)
 * so moving the cursor never triggers re-renders.
 */
export const probe = {
  /** Pointer is over the viewport and not dragging. */
  inside: false,
  key: null as number | null,
  point: null as Vec3 | null,
  normal: null as Vec3 | null,
  clientX: 0,
  clientY: 0,
  /** Increments whenever the probed cell or point changes. */
  revision: 0,
};

export function setProbe(key: number | null, point: Vec3 | null, normal: Vec3 | null): void {
  probe.key = key;
  probe.point = point;
  probe.normal = normal;
  probe.revision++;
}

export function clearProbe(): void {
  if (probe.key === null && probe.point === null) return;
  setProbe(null, null, null);
}

/** World point emphasised in 3D while an inspector row is hovered. */
export const highlight = { point: null as Vec3 | null };

/** Millimetres covered by one screen pixel at the camera's focus distance (0 until the first frame). */
export const viewScale = { mmPerPx: 0 };
