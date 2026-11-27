import { useRef } from 'react';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { useLiveUpdate } from './useLive';
import { PROXIMITY_LABEL } from '../temporal/proximity';
import { stateColor } from '../visualization/Overlays';
import { formatResolution } from '../spatial/units';
import { DOCK_TABS, activeDockTab, dockPatch } from '../tools/dock';
import { Inspector } from '../inspector/Inspector';
import { HistoryPanel } from './HistoryPanel';
import { PayloadPanel } from './PayloadPanel';

/** Replays a CSS animation on an element (used to flash the state when it changes). */
function replay(el: HTMLElement, className: string): void {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

/** Compact live readout (bottom-left): hand-to-robot distance, proximity state, fingertip and grid. */
export function Hud() {
  const dist = useRef<HTMLSpanElement>(null);
  const state = useRef<HTMLDivElement>(null);
  const plan = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const res = useRef<HTMLSpanElement>(null);
  const counts = useRef<HTMLSpanElement>(null);
  const lastState = useRef('');

  useLiveUpdate(() => {
    const v = engine.view;
    const r = v.record;
    if (dist.current) dist.current.textContent = r.proximity.distanceMm.toFixed(1);
    if (plan.current) {
      const pl = r.plan;
      plan.current.hidden = !pl;
      if (pl) plan.current.textContent = `Robot ${pl.state} · ${pl.freeMm >= 1200 ? '≥1200' : pl.freeMm.toFixed(0)} mm of free cells ahead${pl.blockedBy ? ` · blocked by ${pl.blockedBy}` : ''}`;
    }
    if (state.current) {
      state.current.textContent = PROXIMITY_LABEL[r.state];
      state.current.style.color = stateColor(r.state);
      if (lastState.current && lastState.current !== r.state) replay(state.current, 'flash');
      lastState.current = r.state;
    }
    if (tip.current) tip.current.textContent = `${r.fingertip.x.toFixed(1)}, ${r.fingertip.y.toFixed(1)}, ${r.fingertip.z.toFixed(1)}`;
    const levels = [...new Set(v.regions.map((g) => g.level))].sort();
    const active = levels.length ? levels.map((l) => formatResolution(l)).join(' + ') : 'none';
    if (res.current) res.current.textContent = `${engine.mode.toUpperCase()} · refined: ${active}${v.recomputed ? ' · re-voxelized' : ''}`;
    if (counts.current) counts.current.textContent = v.counts.join(' · ');
  });

  return (
    <div className="hud-main" data-testid="hud">
      <div className="hud-dist"><span ref={dist} data-testid="hud-distance" className="mono" /><small>mm</small></div>
      <div className="hud-state" ref={state} data-testid="hud-state" />
      <div className="hud-plan mono" ref={plan} data-testid="hud-plan" />
      <div className="hud-line"><span>Fingertip</span><span className="mono" ref={tip} data-testid="hud-fingertip" /></div>
      <div className="hud-line"><span>Grid</span><span className="mono" ref={res} data-testid="hud-resolution" /></div>
      {/* Per-level cell counts are shown in the legend; this is the one-line summary for assistive tech. */}
      <span className="sr-only" ref={counts} data-testid="hud-counts" />
    </div>
  );
}

/** The right panel is shown while any of its tabs is open. */
export function useDockOpen(): boolean {
  return useUi((s) => s.inspectorOpen || s.historyOpen || s.payloadOpen);
}

/** Right panel with one tab at a time, so history and payload can never open off-screen. */
export function Dock() {
  const set = useUi((s) => s.set);
  const tab = useUi(activeDockTab);
  return (
    <aside className="dock">
      <div className="dock-tabs" role="tablist">
        {DOCK_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`dock-tab ${tab === t.id ? 'on' : ''}`} data-testid={`tab-${t.id}`} onClick={() => set(dockPatch(t.id))}>
            {t.label}
          </button>
        ))}
        <button className="icon-btn" aria-label="Close panel" data-testid="close-sheet" onClick={() => set({ inspectorOpen: false, historyOpen: false, payloadOpen: false })}>×</button>
      </div>
      <div className="dock-body">
        {tab === 'inspector' ? <Inspector /> : null}
        {tab === 'history' ? <HistoryPanel /> : null}
        {tab === 'payload' ? <PayloadPanel /> : null}
      </div>
    </aside>
  );
}
