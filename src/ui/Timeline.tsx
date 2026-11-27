import { useRef } from 'react';
import type { PointerEvent as RPointerEvent } from 'react';
import { engine, useEngine } from '../state/engineRef';
import { formatTimestamp, frameToNs } from '../spatial/units';
import type { SpatialEventType } from '../spatial/types';
import { useLiveUpdate } from './useLive';
import { PALETTE } from '../visualization/palette';
import { ROOM_CREDIT } from '../scene/RoomScan';
import { PROXIMITY_LABEL } from '../temporal/proximity';
import { stateColor } from '../visualization/Overlays';
import { GRAPH_BANDS_MM, distanceToY, frameAtX } from '../tools/timelineGraph';
import { adjacentEvent } from '../tools/shortcuts';
import { NumberField } from './NumberField';
import { Icon } from './Icon';

const MARKERS: Partial<Record<SpatialEventType, string>> = {
  MOVEMENT_START: 'Hand movement start',
  APPROACHING: '100 mm',
  INTERACTION_REGION: '50 mm interaction region',
  NEAR_ROBOT: '20 mm proximity',
  CRITICAL_PROXIMITY: '10 mm proximity',
  CONTACT_CANDIDATE: 'Contact candidate',
  RETRACTION: 'Retraction',
};
const SHORT: Partial<Record<SpatialEventType, string>> = {
  MOVEMENT_START: 'Start', APPROACHING: '100', INTERACTION_REGION: '50', NEAR_ROBOT: '20', CRITICAL_PROXIMITY: '10', CONTACT_CANDIDATE: '0', RETRACTION: 'Retract',
};
const SPEEDS = [0.25, 0.5, 1, 2];
const GRAPH_HEIGHT = 86;
const PLOT_TOP = 20;
const PLOT_BOTTOM = 4;
const PLOT_HEIGHT = GRAPH_HEIGHT - PLOT_TOP - PLOT_BOTTOM;
const MAX_FRAME_FIELD = 999999;
/** Bands that get an axis label; 20 mm is drawn but unlabelled because it sits 5 px from 10 mm. */
const AXIS_LABELS_MM: readonly number[] = [100, 50, 10, 0];
const INK = { band: 'rgba(182,242,58,0.12)', critical: 'rgba(255,181,71,0.4)', event: 'rgba(255,255,255,0.3)', recorded: 'rgba(182,242,58,0.4)', hover: 'rgba(255,255,255,0.4)', head: PALETTE.fine, area: 'rgba(182,242,58,0.10)', tick: 'rgba(120,170,220,0.4)' };
const FRAMES_PER_SECOND = 60;
const TICK_PX = 4;
const MAJOR_TICK_EVERY_S = 5;

/** Total frames represented by the timeline (manual sessions grow with the recording). */
export function timelineFrames(): number {
  return engine.scenario.id === 'manual' ? Math.max(engine.store.length - 1, 600) : engine.lastFrame;
}

const lastRecorded = (): number => engine.store.length - 1;
const markerEvents = () => engine.store.events.filter((ev) => MARKERS[ev.type]);

/** Pauses and shows a recorded frame (clamped to what has been recorded so far). */
export function seekTo(frame: number): void {
  engine.pause();
  engine.seek(Math.min(Math.max(0, Math.round(frame)), lastRecorded()));
}

export function stepFrame(delta: number): void {
  seekTo(engine.view.frameId + delta);
}

export function stepEvent(dir: 1 | -1): void {
  const frames = markerEvents().map((ev) => ev.frameId).sort((a, b) => a - b);
  const target = adjacentEvent(frames, engine.view.frameId, dir);
  if (target !== null) seekTo(target);
}

export function seekEdge(edge: 'start' | 'end'): void {
  seekTo(edge === 'start' ? 0 : lastRecorded());
}

const plotY = (distanceMm: number): number => PLOT_TOP + distanceToY(distanceMm, PLOT_HEIGHT);

export function Timeline() {
  const playing = useEngine((e) => e.playing);
  const speed = useEngine((e) => e.speed);
  const scenarioName = useEngine((e) => e.scenario.name);
  const eventCount = useEngine((e) => e.store.events.length);
  const scenarioId = useEngine((e) => e.scenario.id);
  const plot = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const prox = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const hover = useRef<number | null>(null);

  const redraw = () => drawGraph(canvas.current, timelineFrames(), engine.view.frameId, hover.current);

  useLiveUpdate(() => {
    if (time.current) time.current.textContent = `${formatTimestamp(engine.view.record.tNs)} / ${formatTimestamp(frameToNs(timelineFrames()))}`;
    if (status.current) {
      const s = engine.view.recomputed ? 'RE-VOXELIZED' : engine.isLive && engine.playing ? 'LIVE · RECORDING' : engine.replaying ? 'REPLAY · FROM S(i,j,k,t)' : engine.playing ? 'PLAYING' : 'PAUSED';
      status.current.textContent = s;
      status.current.dataset.kind = s.split(' ')[0].toLowerCase().replace('-', '');
    }
    if (prox.current) {
      const r = engine.view.record;
      prox.current.textContent = `${r.proximity.distanceMm.toFixed(1)} mm · ${PROXIMITY_LABEL[r.state]}`;
      prox.current.style.color = stateColor(r.state);
    }
    redraw();
  });

  const frameFromPointer = (e: RPointerEvent<HTMLDivElement>): number => {
    const r = e.currentTarget.getBoundingClientRect();
    return frameAtX(e.clientX - r.left, r.width, timelineFrames());
  };

  const showHover = (e: RPointerEvent<HTMLDivElement>, frame: number) => {
    const f = Math.min(frame, lastRecorded());
    hover.current = f;
    const el = tip.current;
    if (el) {
      const rec = engine.store.frame(f);
      el.hidden = false;
      el.textContent = `${formatTimestamp(rec.tNs)} · ${rec.proximity.distanceMm.toFixed(1)} mm · f${f}`;
      const r = e.currentTarget.getBoundingClientRect();
      const x = (f / Math.max(1, timelineFrames())) * r.width;
      el.style.left = `${Math.min(Math.max(x, el.offsetWidth / 2), r.width - el.offsetWidth / 2)}px`;
    }
    redraw();
  };

  const hideHover = () => {
    hover.current = null;
    if (tip.current) tip.current.hidden = true;
    redraw();
  };

  const total = timelineFrames();

  return (
    <footer className="timeline" data-testid="timeline">
      <div className="tl-bar">
        <div className="transport" role="group" aria-label="Playback">
          <button className="t-btn" title="Previous event (Shift ←)" aria-label="Previous event" data-testid="prev-event" onClick={() => stepEvent(-1)}><Icon name="prevEvent" /></button>
          <button className="t-btn" title="Back one frame (←)" aria-label="Back one frame" data-testid="step-back" onClick={() => stepFrame(-1)}><Icon name="stepBack" /></button>
          <button className="t-btn primary" data-testid="play" onClick={() => (playing ? engine.pause() : engine.play())} title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'}>
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
          <button className="t-btn" title="Forward one frame (→)" aria-label="Forward one frame" data-testid="step-forward" onClick={() => stepFrame(1)}><Icon name="stepForward" /></button>
          <button className="t-btn" title="Next event (Shift →)" aria-label="Next event" data-testid="next-event" onClick={() => stepEvent(1)}><Icon name="nextEvent" /></button>
        </div>
        <button className="btn" data-testid="restart" onClick={() => engine.restart()} title="Restart and re-simulate">Restart</button>
        <button className="btn" data-testid="replay" onClick={() => engine.replay()} title="Replay from temporal history">Replay</button>
        <div className="seg-group" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button key={s} className={`seg mono ${s === speed ? 'on' : ''}`} aria-pressed={s === speed} onClick={() => engine.setSpeed(s)}>{s}×</button>
          ))}
        </div>
        <span className="tl-scenario">{scenarioName}</span>
        <span className="status-pill mono" ref={status} data-testid="status" />
        <span className="tl-prox mono" ref={prox} data-testid="proximity-readout" />
        <NumberField label="Frame" name="Frame" read={() => engine.view.frameId} onCommit={seekTo} min={0} max={MAX_FRAME_FIELD} step={1} decimals={0} testId="frame-field" />
        <span className="tl-time mono" ref={time} data-testid="timecode" />
      </div>
      <div className="tl-graph">
        <div className="tl-axis" aria-hidden="true" style={{ height: GRAPH_HEIGHT }}>
          <span className="tl-axis-unit">mm</span>
          {AXIS_LABELS_MM.map((b) => <span key={b} style={{ top: plotY(b) }}>{b}</span>)}
        </div>
        <div
          className="tl-plot"
          ref={plot}
          style={{ height: GRAPH_HEIGHT }}
          data-testid="scrubber"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seekTo(frameFromPointer(e)); }}
          onPointerMove={(e) => { const f = frameFromPointer(e); if (e.buttons & 1) seekTo(f); showHover(e, f); }}
          onPointerLeave={hideHover}
        >
          <canvas ref={canvas} className="tl-canvas" />
          {markerEvents().map((ev) => (
            <button
              key={`${scenarioId}-${ev.eventId}-${eventCount}`}
              className={`tl-marker m-${ev.type.toLowerCase()}`}
              style={{ left: `${(ev.frameId / total) * 100}%` }}
              title={`${MARKERS[ev.type]} · ${formatTimestamp(ev.timestampNs)} · ${ev.distanceMm.toFixed(1)} mm`}
              data-testid={`marker-${ev.type}`}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerMove={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); seekTo(ev.frameId); }}
            >
              {SHORT[ev.type]}
            </button>
          ))}
          <div className="tl-hover mono" ref={tip} hidden />
        </div>
      </div>
      <div className="disclaimer">Simulated technology demonstration — not deployed or validated on physical robots. · {ROOM_CREDIT}</div>
    </footer>
  );
}

function eventInk(type: SpatialEventType): string {
  if (type === 'CONTACT_CANDIDATE') return PALETTE.contact;
  if (type === 'NEAR_ROBOT' || type === 'CRITICAL_PROXIMITY' || type === 'INTERACTION_REGION') return INK.critical;
  return INK.event;
}

/** Distance-over-time graph: threshold bands, event lines, the recorded curve, hover line and playhead. */
function drawGraph(c: HTMLCanvasElement | null, total: number, current: number, hoverFrame: number | null): void {
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d');
  if (!ctx || w === 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const x = (f: number) => (f / Math.max(1, total)) * w;
  const vLine = (f: number, top: number, ink: string, width = 1) => {
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x(f), top); ctx.lineTo(x(f), h); ctx.stroke();
  };

  ctx.lineWidth = 1;
  for (const band of [...GRAPH_BANDS_MM, 0]) {
    const y = Math.round(plotY(band)) + 0.5;
    ctx.strokeStyle = band === 10 ? INK.critical : INK.band;
    ctx.setLineDash(band === 0 ? [] : [3, 4]);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.setLineDash([]);
  // Ruler: one tick per second along the baseline, longer every five seconds.
  ctx.strokeStyle = INK.tick;
  for (let s = 0; s * FRAMES_PER_SECOND <= total; s++) {
    const tx = Math.round(x(s * FRAMES_PER_SECOND)) + 0.5;
    const len = s % MAJOR_TICK_EVERY_S === 0 ? TICK_PX * 2 : TICK_PX;
    ctx.beginPath(); ctx.moveTo(tx, plotY(0) - len); ctx.lineTo(tx, plotY(0) + PLOT_BOTTOM); ctx.stroke();
  }
  for (const ev of markerEvents()) vLine(ev.frameId, PLOT_TOP - 4, eventInk(ev.type));

  const n = engine.store.length;
  const dist = (f: number) => engine.store.frame(f).proximity.distanceMm;
  if (n > 0) {
    ctx.beginPath();
    for (let f = 0; f < n; f++) {
      if (f === 0) ctx.moveTo(x(f), plotY(dist(f))); else ctx.lineTo(x(f), plotY(dist(f)));
    }
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineTo(x(n - 1), plotY(0));
    ctx.lineTo(0, plotY(0));
    ctx.closePath();
    ctx.fillStyle = INK.area;
    ctx.fill();
    ctx.fillStyle = INK.recorded;
    ctx.fillRect(0, h - 2, x(n - 1), 2);
  }

  if (hoverFrame !== null && hoverFrame < n) vLine(hoverFrame, PLOT_TOP - 4, INK.hover);
  if (current < n) {
    vLine(current, 0, INK.head, 1.5);
    ctx.fillStyle = INK.head;
    ctx.beginPath(); ctx.arc(x(current), plotY(dist(current)), 3.5, 0, Math.PI * 2); ctx.fill();
  }
}
