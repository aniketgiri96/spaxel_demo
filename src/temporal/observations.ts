import type { SpatialObservation } from '../spatial/types';
import { keyCenter, keyToId, unpackKey } from '../grid/hierarchy';
import type { SpaxelEngine } from '../simulation/engine';
import type { FrameRecord } from './temporalStore';

/** Derives §17 spatial observations from the recorded history (never fabricated). */
export function fingertipObservation(e: SpaxelEngine, frame: FrameRecord = e.view.record): SpatialObservation | null {
  const key = frame.fingertipCellKey;
  if (key === null) return null;
  const u = unpackKey(key);
  const enteredNow = frame.diff.entered.some((c) => c.key === key);
  const prev = frame.frameId > 0 ? e.store.frame(frame.frameId - 1).fingertipCellKey : null;
  return {
    timestampNs: frame.tNs,
    frameId: frame.frameId,
    entityId: 'human.hand.r.index',
    spaxelId: keyToId(key),
    index: { i: u.i, j: u.j, k: u.k },
    worldPositionMm: frame.fingertip,
    occupancy: 'occupied',
    velocityMmPerSec: frame.speedMmPerSec,
    robotDistanceMm: frame.proximity.distanceMm,
    event: enteredNow || prev !== key ? 'ENTERED' : 'OCCUPIED',
  };
}

export interface CellTransition {
  readonly frameId: number;
  readonly tNs: number;
  readonly event: 'ENTERED' | 'EXITED';
  readonly key: number;
  readonly distanceMm: number;
}

/** Fingertip cell ENTERED / EXITED transitions up to frame f (most recent first). */
export function fingertipTransitions(e: SpaxelEngine, f: number, limit = 40): CellTransition[] {
  const out: CellTransition[] = [];
  for (let n = f; n > 0 && out.length < limit; n--) {
    const cur = e.store.frame(n);
    const prev = e.store.frame(n - 1);
    if (cur.fingertipCellKey === prev.fingertipCellKey) continue;
    if (cur.fingertipCellKey !== null) out.push({ frameId: n, tNs: cur.tNs, event: 'ENTERED', key: cur.fingertipCellKey, distanceMm: cur.proximity.distanceMm });
    if (prev.fingertipCellKey !== null) out.push({ frameId: n, tNs: cur.tNs, event: 'EXITED', key: prev.fingertipCellKey, distanceMm: cur.proximity.distanceMm });
  }
  return out;
}

export function cellCenterString(key: number): string {
  const c = keyCenter(key);
  return `${c.x.toFixed(0)}, ${c.y.toFixed(0)}, ${c.z.toFixed(0)}`;
}
