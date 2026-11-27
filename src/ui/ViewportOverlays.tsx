import { useEffect, useRef } from 'react';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { probe, useTools, viewScale } from '../state/toolStore';
import { LEVELS, coordinateDigits, formatResolution } from '../spatial/units';
import type { Level } from '../spatial/types';
import { resolutionOf } from '../grid/hierarchy';
import { PALETTE, SURFACE_COLOR } from '../visualization/palette';
import { probeReadout } from '../tools/probe';
import { formatDelta, formatLength, measureBetween } from '../tools/measure';
import { cellPixels, niceScale } from '../tools/scaleBar';
import { SHORTCUT_HELP } from '../tools/shortcuts';
import { NumberField } from './NumberField';
import { useLiveUpdate } from './useLive';

type LayerKey = 'showBodyCells' | 'showRobotCells' | 'showInterior' | 'showFreeCells' | 'showTrajectory';
const LAYERS: readonly { readonly key: LayerKey; readonly label: string; readonly color: string; readonly kind: 'fill' | 'outline' | 'line' }[] = [
  { key: 'showBodyCells', label: 'Human body cells', color: SURFACE_COLOR.shirt, kind: 'fill' },
  { key: 'showRobotCells', label: 'Robot cells', color: PALETTE.blue, kind: 'fill' },
  { key: 'showInterior', label: 'Interior cells', color: PALETTE.cyan, kind: 'outline' },
  { key: 'showFreeCells', label: 'Free cells', color: PALETTE.free, kind: 'outline' },
  { key: 'showTrajectory', label: 'Trajectory', color: PALETTE.fine, kind: 'line' },
];
const LEVEL_GLYPH_PX: readonly number[] = [12, 10, 8, 6, 4, 3];
const AIR_FILTER_MAX_PCT = 95;
const AIR_FILTER_STEP_PCT = 5;
const SCALE_TARGET_PX = 120;
const TIP_OFFSET_PX = 18;

/** Layer legend: what each colour is, which layers are drawn, cells per grid level, and the air filter. */
export function Legend() {
  const ui = useUi();
  const isolateLevel = useTools((s) => s.isolateLevel);
  const setIsolateLevel = useTools((s) => s.setIsolateLevel);
  const counts = useRef<(HTMLSpanElement | null)[]>([]);

  useLiveUpdate(() => {
    engine.view.counts.forEach((n, level) => {
      const el = counts.current[level];
      if (!el) return;
      el.textContent = n.toLocaleString('en-US');
      el.parentElement?.toggleAttribute('data-empty', n === 0);
    });
  });

  return (
    <section className="legend" aria-label="Layers" data-testid="legend">
      <div className="lg-group">
        <div className="lg-item static"><i className="lg-swatch fill" style={{ color: SURFACE_COLOR.skin }} />Human hand cells</div>
        {LAYERS.map((l) => (
          <button key={l.key} className={`lg-item ${ui[l.key] ? '' : 'off'}`} aria-pressed={ui[l.key]} data-testid={`layer-${l.key}`} onClick={() => ui.set({ [l.key]: !ui[l.key] })}>
            <i className={`lg-swatch ${l.kind}`} style={{ color: l.color }} />{l.label}
          </button>
        ))}
      </div>
      <div className="lg-group">
        <div className="lg-head"><span>Cell size</span><span>Cells</span></div>
        {LEVELS.map((level) => (
          <button
            key={level}
            className={`lv ${isolateLevel === level ? 'on' : ''}`}
            aria-pressed={isolateLevel === level}
            title={isolateLevel === level ? 'Show all levels' : `Show only ${formatResolution(level)} cells`}
            data-testid={`level-${level}`}
            onClick={() => setIsolateLevel(isolateLevel === level ? null : level)}
          >
            <span className="lv-glyph"><i style={{ width: LEVEL_GLYPH_PX[level], height: LEVEL_GLYPH_PX[level] }} /></span>
            <span>{formatResolution(level)}</span>
            <span className="lv-count mono" ref={(el) => { counts.current[level] = el; }} data-testid={`level-count-${level}`} />
          </button>
        ))}
      </div>
      <div className="lg-group" title="Hide mostly-air surface cells that have a fuller cell next to them. Cells that are the only representation of a thin part are kept.">
        <NumberField
          label="Air filter"
          name="Air filter threshold"
          unit="%"
          read={() => Math.round(useUi.getState().airFilter * 100)}
          onCommit={(v) => ui.set({ airFilter: v / 100 })}
          min={0}
          max={AIR_FILTER_MAX_PCT}
          step={AIR_FILTER_STEP_PCT}
          decimals={0}
          steppers
          testId="air-filter"
        />
      </div>
    </section>
  );
}

type TipField = 'id' | 'xyz' | 'state' | 'owner' | 'other' | 'hint';

/** Readout that follows the cursor: the cell under the probe needle, live. */
export function ProbeTip() {
  const root = useRef<HTMLDivElement>(null);
  const fields = useRef<Partial<Record<TipField, HTMLElement | null>>>({});

  useEffect(() => {
    let raf = 0;
    let last = '';
    const write = (id: TipField, text: string) => { const el = fields.current[id]; if (el) el.textContent = text; };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const node = root.current;
      // parentElement, not offsetParent: a hidden node has no offsetParent.
      const host = node?.parentElement;
      if (!node || !host) return;
      const p = probe.point;
      if (!probe.inside || !p) {
        node.hidden = true;
        last = '';
        return;
      }
      node.hidden = false;
      const rect = host.getBoundingClientRect();
      let x = probe.clientX - rect.left + TIP_OFFSET_PX;
      let y = probe.clientY - rect.top + TIP_OFFSET_PX;
      if (x + node.offsetWidth > rect.width) x -= node.offsetWidth + 2 * TIP_OFFSET_PX;
      if (y + node.offsetHeight > rect.height) y -= node.offsetHeight + 2 * TIP_OFFSET_PX;
      node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;

      const tools = useTools.getState();
      const sig = `${probe.revision}|${engine.viewRevision}|${tools.tool}|${tools.pending ? 1 : 0}`;
      if (sig === last) return;
      last = sig;
      const r = probeReadout(engine.view, probe.key, p);
      const dg = coordinateDigits(r.level);
      write('id', r.id ? `${r.id} · ${formatResolution(r.level)}` : 'Surface point');
      write('xyz', `X ${p.x.toFixed(dg)}  Y ${p.y.toFixed(dg)}  Z ${p.z.toFixed(dg)} mm`);
      write('state', r.state === 'Free' ? 'Free' : `${r.state} · fill ${(r.fill * 100).toFixed(1)}%`);
      write('owner', r.owner);
      write('other', `${formatLength(r.otherDistance)} ${r.otherLabel}`);
      const hint = tools.tool !== 'measure' ? ''
        : tools.pending ? `${formatLength(measureBetween(tools.pending.point, p).distance)} from first point · click to finish`
        : 'Click to set the first point · Shift snaps to cell centre';
      write('hint', hint);
      const hintEl = fields.current.hint;
      if (hintEl) hintEl.hidden = hint === '';
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const bind = (id: TipField) => (el: HTMLElement | null) => { fields.current[id] = el; };
  return (
    <div className="probe-tip mono" ref={root} hidden data-testid="probe-tip">
      <b ref={bind('id')} />
      <span ref={bind('xyz')} />
      <span ref={bind('state')} />
      <span ref={bind('owner')} />
      <span ref={bind('other')} />
      <em ref={bind('hint')} hidden />
    </div>
  );
}

function formatScaleLength(mm: number): string {
  if (mm >= 1000) return `${mm / 1000} m`;
  if (mm >= 1) return `${mm} mm`;
  return `${Math.round(mm * 1000)} µm`;
}

/** Scale bar: a round physical length at the current zoom, and how large the finest cells are on screen. */
export function ScaleBar() {
  const bar = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const cell = useRef<HTMLSpanElement>(null);

  useLiveUpdate(() => {
    const mmPerPx = viewScale.mmPerPx;
    if (!(mmPerPx > 0)) return;
    const s = niceScale(mmPerPx, SCALE_TARGET_PX);
    if (bar.current) bar.current.style.width = `${s.widthPx.toFixed(1)}px`;
    if (label.current) label.current.textContent = formatScaleLength(s.lengthMm);
    const finest = engine.view.counts.reduce<Level>((best, n, level) => (n > 0 ? (level as Level) : best), 0);
    const px = cellPixels(resolutionOf(finest), mmPerPx);
    if (cell.current) cell.current.textContent = `${formatResolution(finest)} cell = ${px < 10 ? px.toFixed(1) : px.toFixed(0)} px`;
  }, () => viewScale.mmPerPx.toPrecision(4));

  return (
    <div className="scale mono" data-testid="scale-bar" title="Scale at the camera's orbit target">
      <span ref={label} />
      <div className="scale-rule" ref={bar} />
      <span className="scale-cell" ref={cell} />
    </div>
  );
}

/** List of pinned measurements, shown while the measure tool is active or any measurement exists. */
export function MeasureList() {
  const tool = useTools((s) => s.tool);
  const measurements = useTools((s) => s.measurements);
  const pending = useTools((s) => s.pending);
  const remove = useTools((s) => s.removeMeasurement);
  const clear = useTools((s) => s.clearMeasurements);
  if (tool !== 'measure' && measurements.length === 0) return null;
  return (
    <aside className="panel measures" data-testid="measure-panel">
      <header className="panel-head">
        <div className="panel-title">Measurements</div>
        {measurements.length > 0 ? <button className="btn small" onClick={clear}>Clear all</button> : null}
      </header>
      {measurements.length === 0 ? (
        <p className="hint">{pending ? 'Click the second point. Esc cancels.' : 'Click two cells or surface points. Hold Shift to snap to a cell centre.'}</p>
      ) : (
        <ol className="measure-list">
          {measurements.map((m, n) => {
            const r = measureBetween(m.a.point, m.b.point);
            return (
              <li key={m.id}>
                <span className="measure-index mono">{n + 1}</span>
                <span className="measure-value mono">
                  <b>{formatLength(r.distance)}</b>
                  <small>Δx {formatDelta(r.dx)} · Δy {formatDelta(r.dy)} · Δz {formatDelta(r.dz)}{m.a.snapped || m.b.snapped ? ' · snapped' : ''}</small>
                </span>
                <button className="icon-btn" aria-label={`Delete measurement ${n + 1}`} onClick={() => remove(m.id)}>×</button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

export function HelpCard() {
  const open = useTools((s) => s.helpOpen);
  const toggle = useTools((s) => s.toggleHelp);
  if (!open) return null;
  return (
    <aside className="panel help" data-testid="help-panel">
      <header className="panel-head">
        <div className="panel-title">Keyboard</div>
        <button className="icon-btn" aria-label="Close" onClick={toggle}>×</button>
      </header>
      <dl className="keys">
        {SHORTCUT_HELP.map(([keys, what]) => (
          <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
    </aside>
  );
}
