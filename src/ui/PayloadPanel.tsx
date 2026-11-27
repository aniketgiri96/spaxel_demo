import { useRef } from 'react';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { useLiveUpdate } from './useLive';
import { materialFill } from '../occupancy/fill';
import { keyToId, resolutionOf, unpackKey } from '../grid/hierarchy';

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Conceptual robot communication payload built from live state. Not a deployed protocol. */
export function buildPayload() {
  const v = engine.view;
  const rec = v.record;
  const key = rec.fingertipCellKey;
  const u = key !== null ? unpackKey(key) : null;
  const cell = key !== null ? v.cells.get(key) : undefined;
  return {
    schema: 'spaxel.proximity/0.1-concept',
    t_ns: rec.tNs,
    frame: rec.frameId,
    source: { entity: 'human', link: 'right_index_distal' },
    spaxel: u && key !== null ? { id: keyToId(key), level: u.level, res_mm: resolutionOf(u.level),
      fill: Math.round((cell ? materialFill(cell, v.parts) : 0) * 1000) / 1000, ijk: [u.i, u.j, u.k] } : null,
    position_mm: [r1(rec.fingertip.x), r1(rec.fingertip.y), r1(rec.fingertip.z)],
    velocity_mm_s: [r1(rec.velocity.x), r1(rec.velocity.y), r1(rec.velocity.z)],
    nearest_robot_link: rec.proximity.robotPartId.replace('robot.', ''),
    distance_mm: r1(rec.proximity.distanceMm),
    closest_points_mm: { human: [r1(rec.proximity.humanPoint.x), r1(rec.proximity.humanPoint.y), r1(rec.proximity.humanPoint.z)], robot: [r1(rec.proximity.robotPoint.x), r1(rec.proximity.robotPoint.y), r1(rec.proximity.robotPoint.z)] },
    state: rec.state,
    occupied_cells: { L0_50mm: v.counts[0], L1_10mm: v.counts[1], L2_2mm: v.counts[2], L3_0_4mm: v.counts[3], L4_0_08mm: v.counts[4], L5_0_016mm: v.counts[5] },
  };
}

export function PayloadPanel() {
  const open = useUi((s) => s.payloadOpen);
  const set = useUi((s) => s.set);
  const pre = useRef<HTMLPreElement>(null);
  useLiveUpdate(() => {
    if (pre.current) pre.current.textContent = JSON.stringify(buildPayload(), null, 2);
  }, () => `${useUi.getState().payloadOpen}`);
  if (!open) return null;
  return (
    <aside className="panel payload" data-testid="payload-panel">
      <header className="panel-head">
        <div>
          <div className="eyebrow">Conceptual robot payload</div>
          <div className="panel-title">Proximity message</div>
        </div>
        <button className="icon-btn" onClick={() => set({ payloadOpen: false })}>×</button>
      </header>
      <pre className="json" ref={pre} />
      <footer className="panel-foot">Illustrative message structure generated from live simulation state. Not a deployed or validated robot protocol.</footer>
    </aside>
  );
}
