import type { Level, ProximityState, SpatialEvent, Vec3 } from '../spatial/types';
import type { AdaptiveLatch, RefineRegion, ResolutionMode } from '../grid/adaptive';
import type { ActiveCell } from '../occupancy/occupancyEngine';
import type { HumanPoseInput } from '../simulation/human';
import type { RobotPoseInput } from '../simulation/robot';
import type { ProximityResult } from './proximity';
import type { RobotPlan } from '../simulation/sharedSpace';

/** S(i,j,k,t): per-frame record plus occupancy as keyframes + diffs. */

export interface CellDiff {
  /** Cells that began being occupied this frame (ENTERED). */
  readonly entered: readonly ActiveCell[];
  /** Cells still occupied whose association / distance changed (OCCUPIED update). */
  readonly updated: readonly ActiveCell[];
  /** Keys that stopped being occupied this frame (EXITED). */
  readonly exited: Float64Array;
}

export interface FrameRecord {
  readonly frameId: number;
  readonly tNs: number;
  readonly human: HumanPoseInput;
  readonly robot: RobotPoseInput;
  /** True when the robot moved this frame and was therefore resolved at 50 mm outside refinement regions. */
  readonly robotCoarse: boolean;
  readonly fingertip: Vec3;
  readonly velocity: Vec3;
  readonly speedMmPerSec: number;
  readonly proximity: ProximityResult;
  readonly state: ProximityState;
  readonly latch: AdaptiveLatch;
  readonly mode: ResolutionMode;
  readonly regions: readonly RefineRegion[];
  readonly fingertipCellKey: number | null;
  readonly fingertipLevel: Level;
  readonly counts: readonly number[];
  readonly events: readonly SpatialEvent[];
  /** Cell-based plan of the robot for this frame (shared-space scenario only). */
  readonly plan?: RobotPlan;
  readonly diff: CellDiff;
}

/** Full snapshots are large with fine whole-body cells, so they are sparse; diffs between them are small. */
export const KEYFRAME_INTERVAL = 300;
/** Temporal neighbourhood queries look at most this many frames (60 s) each way, keeping per-frame cost bounded. */
const SCAN_LIMIT = 3600;

export class TemporalStore {
  private readonly frames: FrameRecord[] = [];
  private readonly keyframes = new Map<number, ReadonlyMap<number, ActiveCell>>();
  private readonly allEvents: SpatialEvent[] = [];
  /** Prefix sums of entered / exited cell counts per frame. */
  private readonly cumEntered: number[] = [];
  private readonly cumExited: number[] = [];
  private cursor: { frame: number; cells: Map<number, ActiveCell> } | null = null;

  get length(): number {
    return this.frames.length;
  }

  get events(): readonly SpatialEvent[] {
    return this.allEvents;
  }

  frame(f: number): FrameRecord {
    const r = this.frames[f];
    if (!r) throw new RangeError(`Frame ${f} not recorded (have ${this.frames.length})`);
    return r;
  }

  last(): FrameRecord | null {
    return this.frames[this.frames.length - 1] ?? null;
  }

  append(record: FrameRecord, cells: ReadonlyMap<number, ActiveCell>): void {
    if (record.frameId !== this.frames.length) throw new Error(`Out-of-order frame ${record.frameId}`);
    this.frames.push(record);
    const n = this.frames.length - 1;
    this.cumEntered.push((this.cumEntered[n - 1] ?? 0) + record.diff.entered.length);
    this.cumExited.push((this.cumExited[n - 1] ?? 0) + record.diff.exited.length);
    this.allEvents.push(...record.events);
    if (record.frameId % KEYFRAME_INTERVAL === 0) this.keyframes.set(record.frameId, new Map(cells));
  }

  /** Reconstructs the occupied cell set at frame f from the nearest keyframe plus diffs. */
  cellsAt(f: number): ReadonlyMap<number, ActiveCell> {
    this.frame(f);
    const kf = f - (f % KEYFRAME_INTERVAL);
    let start: number;
    let cells: Map<number, ActiveCell>;
    if (this.cursor && this.cursor.frame <= f && this.cursor.frame >= kf) {
      start = this.cursor.frame + 1;
      cells = this.cursor.cells;
    } else {
      cells = new Map(this.keyframes.get(kf));
      start = kf + 1;
    }
    for (let n = start; n <= f; n++) applyDiff(cells, this.frames[n].diff);
    this.cursor = { frame: f, cells };
    // Live reconstruction buffer: valid until the next cellsAt() call.
    return cells;
  }

  /** Total ENTERED / EXITED cell transitions recorded up to frame f. */
  transitionTotals(f: number): { entered: number; exited: number } {
    return { entered: this.cumEntered[f] ?? 0, exited: this.cumExited[f] ?? 0 };
  }

  /** Frames [from, to] inclusive, clamped to the recorded range. */
  range(from: number, to: number): FrameRecord[] {
    return this.frames.slice(Math.max(0, from), Math.min(this.frames.length, to + 1));
  }

  /** Entry/exit frames of a cell around frame f, derived from the diff history. */
  cellInterval(key: number, f: number): { entry: number | null; exit: number | null } {
    let entry: number | null = null;
    let exitedBefore = false;
    for (let n = f; n >= Math.max(0, f - SCAN_LIMIT); n--) {
      const d = this.frames[n].diff;
      if (d.entered.some((c) => c.key === key)) { entry = n; break; }
      if (n < f && d.exited.includes(key)) { exitedBefore = true; break; }
    }
    // Present since the first frame of the recording.
    if (entry === null && !exitedBefore && f <= SCAN_LIMIT && this.keyframes.get(0)?.has(key)) entry = 0;
    let exit: number | null = null;
    for (let n = f + 1; n < Math.min(this.frames.length, f + SCAN_LIMIT); n++) {
      const d = this.frames[n].diff;
      if (d.exited.includes(key)) { exit = n; break; }
    }
    return { entry, exit };
  }

  /** Previous / next distinct fingertip cell around frame f. */
  fingertipNeighbours(f: number): { prev: number | null; prevFrame: number | null; next: number | null; nextFrame: number | null } {
    const cur = this.frame(f).fingertipCellKey;
    let prev: number | null = null, prevFrame: number | null = null, next: number | null = null, nextFrame: number | null = null;
    for (let n = f - 1; n >= Math.max(0, f - SCAN_LIMIT); n--) {
      const k = this.frames[n].fingertipCellKey;
      if (k !== cur) { prev = k; prevFrame = n; break; }
    }
    for (let n = f + 1; n < Math.min(this.frames.length, f + SCAN_LIMIT); n++) {
      const k = this.frames[n].fingertipCellKey;
      if (k !== cur) { next = k; nextFrame = n; break; }
    }
    return { prev, prevFrame, next, nextFrame };
  }
}

export function applyDiff(cells: Map<number, ActiveCell>, diff: CellDiff): void {
  for (let n = 0; n < diff.exited.length; n++) cells.delete(diff.exited[n]);
  for (const c of diff.entered) cells.set(c.key, c);
  for (const c of diff.updated) cells.set(c.key, c);
}

export function computeDiff(prev: ReadonlyMap<number, ActiveCell> | null, next: ReadonlyMap<number, ActiveCell>): CellDiff {
  const entered: ActiveCell[] = [];
  const updated: ActiveCell[] = [];
  const exited: number[] = [];
  for (const [k, c] of next) {
    const p = prev?.get(k);
    if (!p) entered.push(c);
    else if (p.partIndex !== c.partIndex || p.entityMask !== c.entityMask || p.sdf !== c.sdf || p.fill !== c.fill) updated.push(c);
  }
  if (prev) for (const k of prev.keys()) if (!next.has(k)) exited.push(k);
  return { entered, updated, exited: Float64Array.from(exited) };
}
