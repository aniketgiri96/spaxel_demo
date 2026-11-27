import { useRef } from 'react';
import { engine, useEngine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { useLiveUpdate } from './useLive';
import { formatTimestamp } from '../spatial/units';
import { keyToId } from '../grid/hierarchy';
import { fingertipObservation, fingertipTransitions } from '../temporal/observations';

const EVENT_LABEL: Record<string, string> = {
  MOVEMENT_START: 'Hand movement start', SEPARATED: 'Separated', APPROACHING: 'Approaching · 100 mm', INTERACTION_REGION: 'Interaction region · 50 mm',
  NEAR_ROBOT: 'Near robot · 20 mm', CRITICAL_PROXIMITY: 'Critical proximity · 10 mm', CONTACT_CANDIDATE: 'Geometric contact candidate', RETRACTION: 'Retraction',
};

/** Simulation history: spatial events, fingertip cell transitions and the current observation record. */
export function HistoryPanel() {
  const open = useUi((s) => s.historyOpen);
  const set = useUi((s) => s.set);
  useEngine((e) => e.store.events.length);
  const transitions = useRef<HTMLOListElement>(null);
  const obs = useRef<HTMLPreElement>(null);
  const stats = useRef<HTMLDivElement>(null);

  useLiveUpdate(() => {
    if (!useUi.getState().historyOpen) return;
    const f = engine.view.frameId;
    if (transitions.current) {
      transitions.current.innerHTML = fingertipTransitions(engine, f, 30).map((t) =>
        `<li data-frame="${t.frameId}" class="tr-${t.event.toLowerCase()}"><span class="ev">${t.event}</span><span class="mono">${keyToId(t.key)}</span><span class="mono t">${formatTimestamp(t.tNs)}</span></li>`,
      ).join('');
    }
    if (obs.current) obs.current.textContent = JSON.stringify(fingertipObservation(engine), (k, v) => (typeof v === 'number' && k !== 'frameId' && k !== 'timestampNs' && !['i', 'j', 'k'].includes(k) ? Number(v.toFixed(2)) : v), 2);
    if (stats.current) {
      const { entered, exited } = engine.store.transitionTotals(f);
      const c = engine.view.counts;
      stats.current.innerHTML = `<span><b>${f + 1}</b> frames</span><span><b>${entered}</b> entered</span><span><b>${exited}</b> exited</span><span><b>${c.join('/')}</b> L0–L5</span>`;
    }
  }, () => `${useUi.getState().historyOpen}`);

  if (!open) return null;
  const events = engine.store.events;
  return (
    <aside className="panel history" data-testid="history-panel">
      <header className="panel-head">
        <div>
          <div className="eyebrow">Simulation history · S(i, j, k, t)</div>
          <div className="panel-title">{engine.scenario.name}</div>
        </div>
        <button className="icon-btn" onClick={() => set({ historyOpen: false })}>×</button>
      </header>
      <div className="stats" ref={stats} />
      <h4>Spatial events</h4>
      <ol className="events">
        {events.map((ev) => (
          <li key={ev.eventId} onClick={() => { engine.pause(); engine.seek(ev.frameId); }} data-testid={`event-${ev.type}`}>
            <span className="ev">{EVENT_LABEL[ev.type] ?? ev.type}</span>
            <span className="mono">{ev.distanceMm.toFixed(1)} mm</span>
            <span className="mono t">{formatTimestamp(ev.timestampNs)}</span>
          </li>
        ))}
      </ol>
      <h4>Fingertip cell transitions</h4>
      <ol
        className="transitions"
        ref={transitions}
        onClick={(e) => {
          const li = (e.target as HTMLElement).closest('li');
          const f = li?.getAttribute('data-frame');
          if (f) { engine.pause(); engine.seek(Number(f)); }
        }}
      />
      <h4>Current observation</h4>
      <pre className="json" ref={obs} />
    </aside>
  );
}
