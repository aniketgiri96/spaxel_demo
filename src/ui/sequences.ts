import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { fx, resetFx, setFx, tween } from '../visualization/fx';
import { runSequence, stopSequence } from '../visualization/sequencer';
import { getControls, lookAtPoint, setView } from '../scene/cameraBus';
import { keyCenter } from '../grid/hierarchy';
import { v3 } from '../geometry/vec';

const ui = () => useUi.getState();

// ---------------- Intro ----------------
export function startIntro(): void {
  if (!getControls()) {
    setTimeout(startIntro, 80);
    return;
  }
  resetFx();
  setFx('silhouette', 1);
  engine.loadScenario('static');
  engine.setMode('coarse');
  ui().set({ phase: 'intro', viewMode: 'geometry', sequence: 'intro' });
  void getControls()?.setLookAt(-60, 1250, 4600, 0, 1020, 0, false);
  runSequence('intro', [
    { at: 0.4, run: () => void getControls()?.setLookAt(-260, 1350, 3700, 0, 1050, 0, true) },
    { at: 1.4, run: () => tween('introGrid', 1, 2.0) },
    { at: 3.4, run: () => tween('introCube', 1, 0.8) },
    { at: 3.9, run: () => { const k = engine.view.record.fingertipCellKey; if (k !== null) lookAtPoint(keyCenter(k), 820, v3(-0.4, 0.3, 0.87)); } },
  ], () => ui().set({ sequence: 'none' }));
}

const PLOT_RADIUS_MM = 1800;
const PLOT_SECONDS = 1.1;
const ENTER_PLOT_SECONDS = 1.8;

/** Redraws the cells outward from the fingertip, like a plotter laying the drawing down. */
export function plotIn(durationSec = PLOT_SECONDS): void {
  if (ui().sequence !== 'none') return;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  fx.revealOrigin = engine.view.human.fingertip;
  fx.revealRadius = PLOT_RADIUS_MM;
  setFx('cellReveal', 0);
  tween('cellReveal', 1, durationSec);
}

export function enterMain(): void {
  stopSequence();
  tween('silhouette', 0, 1.2);
  tween('introGrid', 0, 1.0);
  tween('introCube', 0, 0.6);
  engine.setMode('adaptive');
  engine.loadScenario('shared');
  ui().set({ phase: 'main', viewMode: 'spaxels', sequence: 'none' });
  setView('reset', false);
  plotIn(ENTER_PLOT_SECONDS);
  ui().notify('Press Space: the robot walks in and plans its path from the cells.');
}

// ---------------- Geometry → spaxels ----------------
export function runConversion(onDone?: () => void): void {
  engine.pause();
  engine.setMode('medium');
  engine.setSelection({ kind: 'group', group: 'hand' });
  ui().set({ viewMode: 'geometry', sequence: 'conversion', comparison: false, inspectorOpen: true });
  const palm = engine.view.human.palmCenter;
  fx.revealOrigin = engine.view.human.wrist;
  fx.revealRadius = 330;
  setFx('cellReveal', 0);
  setFx('meshOpacity', 1);
  lookAtPoint(palm, 640, v3(0.18, 0.38, 0.91));
  runSequence('conversion', [
    { at: 0.9, run: () => { tween('wireOpacity', 1, 1.0); setFx('highlight', 1.6); } },
    { at: 1.9, run: () => tween('handGridOpacity', 1, 1.0) },
    { at: 2.9, run: () => { ui().set({ viewMode: 'hybrid' }); tween('cellReveal', 1, 2.6); } },
    { at: 5.6, run: () => { tween('wireOpacity', 0, 0.9); ui().set({ viewMode: 'spaxels' }); setFx('highlight', 1); } },
    { at: 6.6, run: () => { tween('handGridOpacity', 0, 0.8); engine.setSelection({ kind: 'fingertip' }); lookAtPoint(engine.view.human.fingertip, 260, v3(0.1, 0.4, 0.91)); } },
    { at: 8.0, run: () => { fx.revealOrigin = null; } },
  ], () => {
    ui().set({ sequence: 'none' });
    ui().notify('Fingertip spaxel selected — coordinates are live in the inspector.');
    onDone?.();
  });
}

export function toggleComparison(): void {
  const on = !ui().comparison;
  ui().set({ comparison: on });
  if (on) {
    engine.pause();
    if (engine.mode === 'adaptive' || engine.mode === 'coarse') engine.setMode('medium');
    lookAtPoint(engine.view.human.palmCenter, 560, v3(0.18, 0.38, 0.91));
  }
}

// ---------------- Investor presentation ----------------
interface Chapter {
  readonly title: string;
  readonly caption: string;
  readonly duration: number;
  readonly enter: () => void;
  readonly extra?: { at: number; run: () => void }[];
}

const CHAPTERS: Chapter[] = [
  {
    title: 'Space is continuous.', caption: 'A person and a humanoid robot share one physical room.', duration: 5.5,
    enter: () => {
      resetFx();
      engine.loadScenario('approach');
      engine.setSpeed(1);
      engine.setMode('adaptive');
      engine.setSelection({ kind: 'fingertip' });
      ui().set({ viewMode: 'geometry', comparison: false, inspectorOpen: false, historyOpen: false, payloadOpen: false, legendOpen: false });
      setView('reset');
    },
  },
  {
    title: 'Space becomes addressable.', caption: 'SPAXEL divides it into cubic cells — every one a real volume with its own coordinates.', duration: 6.5,
    enter: () => {
      fx.revealOrigin = v3(600, 950, 0);
      fx.revealRadius = 2400;
      setFx('cellReveal', 0);
      ui().set({ viewMode: 'spaxels' });
      tween('cellReveal', 1, 4.2);
    },
  },
  {
    title: 'Movement becomes spatial data.', caption: 'As the robot walks in, the cells it occupies change frame by frame.', duration: 3.6,
    enter: () => {
      fx.revealOrigin = null;
      setFx('cellReveal', 1);
      engine.restart();
    },
  },
  {
    title: 'Resolution adapts to interaction.', caption: 'Near the fingertip the cells refine — 50 mm, 10 mm, 2 mm — and the distance is measured exactly.', duration: 6.2,
    enter: () => {
      lookAtPoint(v3(230, 1380, 90), 900, v3(0.1, 0.2, 0.97));
    },
    extra: [
      { at: 3.0, run: () => lookAtPoint(engine.view.human.fingertip, 300, v3(-0.1, 0.25, 0.96)) },
    ],
  },
  {
    title: 'Every cell has a history.', caption: 'Each moment is stored as S(i, j, k, t). This is a replay from that record, not a new simulation.', duration: 7.5,
    enter: () => {
      setView('reset');
      engine.setSpeed(2);
      engine.replay();
    },
  },
  {
    title: 'Spatial information becomes actionable.', caption: 'Distance, cell and closest points, ready to hand to a robot controller — shown here as a concept.', duration: 7.5,
    enter: () => {
      const contact = engine.store.events.find((e) => e.type === 'CONTACT_CANDIDATE');
      engine.pause();
      engine.setSpeed(1);
      if (contact) engine.seek(contact.frameId);
      ui().set({ payloadOpen: true });
      lookAtPoint(engine.view.record.proximity.robotPoint, 420, v3(-0.25, 0.3, 0.92));
    },
  },
  {
    title: 'SPAXEL', caption: 'A measurable representation of shared physical space.', duration: 6,
    enter: () => {
      ui().set({ payloadOpen: false });
      setView('reset');
    },
  },
];

export function startPresentation(): void {
  stopSequence();
  ui().set({ phase: 'main', sequence: 'presentation' });
  const steps: { at: number; run: () => void }[] = [];
  let t = 0;
  CHAPTERS.forEach((ch, index) => {
    steps.push({ at: t, run: () => { ui().set({ chapter: { index, title: ch.title, caption: ch.caption } }); ch.enter(); } });
    for (const x of ch.extra ?? []) steps.push({ at: t + x.at, run: x.run });
    t += ch.duration;
  });
  steps.push({ at: t, run: () => undefined });
  runSequence('presentation', steps, () => {
    ui().set({ sequence: 'none', chapter: null });
    ui().notify('Presentation complete — the environment is yours to explore.');
  });
}

export function stopPresentation(message = 'Presentation paused — explore freely.'): void {
  if (ui().sequence !== 'presentation') return;
  stopSequence();
  fx.revealOrigin = null;
  setFx('cellReveal', 1);
  engine.setSpeed(1);
  ui().set({ sequence: 'none', chapter: null, viewMode: 'spaxels' });
  ui().notify(message);
}

export const PRESENTATION_CHAPTERS = CHAPTERS.length;
