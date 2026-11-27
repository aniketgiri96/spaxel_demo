import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent as RPointerEvent } from 'react';
import { engine, useEngine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { highlight } from '../state/toolStore';
import { inspect } from './inspect';
import type { InspectorData } from './inspect';
import { mm, num, vec } from './format';
import { useLiveUpdate } from '../ui/useLive';
import { focusSelection } from '../scene/cameraBus';
import { FINGERS } from '../simulation/human';
import { coordinateDigits, formatResolution } from '../spatial/units';
import type { Vec3 } from '../spatial/types';

type FieldId =
  | 'heading' | 'entityId' | 'entityName' | 'entityType'
  | 'x' | 'y' | 'z' | 'level' | 'resolution' | 'i' | 'j' | 'k' | 'spaxelId'
  | 'occState' | 'fill' | 'confidence' | 'association'
  | 'timestamp' | 'frameId' | 'prevCell' | 'nextCell' | 'entry' | 'exit'
  | 'distance' | 'robotPoint' | 'humanPoint' | 'proxLabel';

const SECTIONS: { title: string; fields: [FieldId, string][] }[] = [
  { title: 'Entity', fields: [['entityId', 'Entity ID'], ['entityName', 'Name'], ['entityType', 'Type']] },
  { title: 'Spatial', fields: [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['level', 'Grid level'], ['resolution', 'Resolution'], ['i', 'i'], ['j', 'j'], ['k', 'k'], ['spaxelId', 'Spaxel ID']] },
  { title: 'Occupancy', fields: [['occState', 'State'], ['fill', 'Material fill'], ['confidence', 'Confidence'], ['association', 'Entity association']] },
  { title: 'Temporal', fields: [['timestamp', 'Timestamp'], ['frameId', 'Frame ID'], ['prevCell', 'Previous cell'], ['nextCell', 'Next cell'], ['entry', 'Entry time'], ['exit', 'Exit time']] },
  { title: 'Proximity', fields: [['distance', 'Distance'], ['robotPoint', 'Closest robot point'], ['humanPoint', 'Closest human point']] },
];

const SELECTION_FIELDS: ReadonlySet<string> = new Set(['x', 'y', 'z', 'i', 'j', 'k', 'spaxelId']);
const POINT_FIELDS: ReadonlySet<string> = new Set([...SELECTION_FIELDS, 'distance', 'robotPoint', 'humanPoint']);

/** World point a row refers to, so hovering the row can mark it in the 3D view. */
function pointForField(id: string | undefined, d: InspectorData): Vec3 | null {
  if (!id) return null;
  if (SELECTION_FIELDS.has(id)) return { x: d.spatial.x, y: d.spatial.y, z: d.spatial.z };
  if (id === 'robotPoint' || id === 'distance') return d.proximity.robotPoint;
  if (id === 'humanPoint') return d.proximity.humanPoint;
  return null;
}

/**
 * Technical inspector. Layout re-renders only on selection change; values are written directly each frame.
 * Hovering a row that has a position marks it in 3D; clicking a value copies it.
 */
export function Inspector() {
  const notify = useUi((s) => s.notify);
  const selKind = useEngine((e) => e.selection.kind);
  const refs = useRef<Partial<Record<FieldId, HTMLElement | null>>>({});
  const data = useRef<InspectorData | null>(null);

  useEffect(() => () => { highlight.point = null; }, []);

  useLiveUpdate(() => {
    const d = inspect(engine);
    data.current = d;
    const dg = coordinateDigits(d.spatial.level);
    const vals: Record<FieldId, string> = {
      heading: d.heading,
      entityId: d.entity.id, entityName: d.entity.name, entityType: d.entity.type,
      x: mm(d.spatial.x, dg), y: mm(d.spatial.y, dg), z: mm(d.spatial.z, dg),
      level: String(d.spatial.level), resolution: formatResolution(d.spatial.level),
      i: String(d.spatial.i), j: String(d.spatial.j), k: String(d.spatial.k), spaxelId: d.spatial.spaxelId,
      occState: d.occupancy.state, fill: d.occupancy.state === 'Free' ? '0.0%' : `${(d.occupancy.fill * 100).toFixed(1)}%`, confidence: num(d.occupancy.confidence, 2), association: d.occupancy.association,
      timestamp: d.temporal.timestamp, frameId: String(d.temporal.frameId), prevCell: d.temporal.prevCell, nextCell: d.temporal.nextCell,
      entry: d.temporal.entry, exit: d.temporal.exit,
      distance: mm(d.proximity.distance), robotPoint: vec(d.proximity.robotPoint), humanPoint: vec(d.proximity.humanPoint), proxLabel: d.proximity.label,
    };
    for (const [id, el] of Object.entries(refs.current)) if (el) el.textContent = vals[id as FieldId];
    const occ = refs.current.occState;
    if (occ) occ.dataset.state = d.occupancy.state.split(' ')[0].toLowerCase();
  });

  const bind = (id: FieldId) => (el: HTMLElement | null) => { refs.current[id] = el; };

  const onHover = (e: RPointerEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-field]');
    highlight.point = row && data.current ? pointForField(row.dataset.field, data.current) : null;
  };

  const onCopy = (e: MouseEvent<HTMLDivElement>) => {
    const text = (e.target as HTMLElement).closest('dd')?.textContent;
    if (!text) return;
    if (!navigator.clipboard) {
      notify('Clipboard is not available in this browser context.');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => notify(`Copied ${text}`),
      () => notify('Could not copy — the browser blocked clipboard access.'),
    );
  };

  return (
    <aside className="panel inspector" data-testid="inspector">
      <header className="panel-head">
        <div>
          <div className="eyebrow">Selection</div>
          <div className="panel-title" ref={bind('heading')} data-testid="inspector-heading" />
        </div>
        <button className="btn small" title="Focus camera on selection (F)" onClick={focusSelection}>Focus</button>
      </header>
      <div className="select-row">
        <span className="eyebrow">Select</span>
        <button className={`chip ${selKind === 'fingertip' ? 'on' : ''}`} onClick={() => engine.setSelection({ kind: 'fingertip' })}>Fingertip</button>
        <button className="chip" onClick={() => engine.setSelection({ kind: 'group', group: 'hand' })}>Hand</button>
        <button className="chip" onClick={() => engine.setSelection({ kind: 'entity', entityId: 'human' })}>Human</button>
        <button className="chip" onClick={() => engine.setSelection({ kind: 'part', partId: 'robot.forearm.l' })}>Robot forearm</button>
        <button className="chip" onClick={() => engine.setSelection({ kind: 'entity', entityId: 'robot' })}>Robot</button>
      </div>
      <div className="select-row">
        <span className="eyebrow">Finger</span>
        {FINGERS.map((f) => (
          <button key={f} className="chip" onClick={() => engine.setSelection({ kind: 'group', group: `finger:${f}` })}>{f}</button>
        ))}
      </div>
      <div className="inspector-body" onPointerOver={onHover} onPointerLeave={() => { highlight.point = null; }} onClick={onCopy}>
        {SECTIONS.map((s) => (
          <details key={s.title} className="sec" open>
            <summary>
              <span>{s.title}</span>
              {s.title === 'Proximity' ? <span className="sub" ref={bind('proxLabel')} /> : null}
            </summary>
            <dl>
              {s.fields.map(([id, label]) => (
                <div key={id} className={`row ${POINT_FIELDS.has(id) ? 'has-point' : ''}`} data-field={id}>
                  <dt>{label}</dt>
                  <dd ref={bind(id)} data-testid={`insp-${id}`} title="Click to copy" />
                </div>
              ))}
            </dl>
          </details>
        ))}
      </div>
      <footer className="panel-foot">Hover a cell to probe it; click to select. Double-click a body part to focus, Alt-click for a single phalanx. Hover a position row to mark it in 3D; click any value to copy it.</footer>
    </aside>
  );
}
