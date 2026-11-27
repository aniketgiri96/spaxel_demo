import { useEffect } from 'react';
import { useUi } from '../state/uiStore';
import { enterMain, stopPresentation, PRESENTATION_CHAPTERS } from './sequences';

export function IntroOverlay() {
  const phase = useUi((s) => s.phase);
  if (phase !== 'intro') return null;
  return (
    <div className="intro" data-testid="intro">
      <div className="intro-copy">
        <div className="brand-large">SPAXEL</div>
        <h1>Space, made addressable.</h1>
        <p className="lead">SPAXEL transforms physical space into adaptive, measurable, time-aware spatial cells.</p>
        <p className="secondary">Every movement occupies space. Every space has coordinates. Every interaction has time.</p>
        <button className="cta" onClick={enterMain} data-testid="cta">Explore Spatial Computing</button>
        <div className="intro-foot">Move the cursor over a figure to light up the cell beneath it. Simulated technology demonstration.</div>
      </div>
    </div>
  );
}

export function PresentationOverlay() {
  const chapter = useUi((s) => s.chapter);
  const sequence = useUi((s) => s.sequence);
  useEffect(() => {
    if (sequence !== 'presentation') return;
    const interrupt = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('[data-presentation-keep]')) return;
      stopPresentation();
    };
    const timer = setTimeout(() => {
      window.addEventListener('pointerdown', interrupt, true);
      window.addEventListener('wheel', interrupt, true);
      window.addEventListener('keydown', interrupt, true);
    }, 300);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', interrupt, true);
      window.removeEventListener('wheel', interrupt, true);
      window.removeEventListener('keydown', interrupt, true);
    };
  }, [sequence]);
  if (sequence !== 'presentation' || !chapter) return null;
  const final = chapter.index === PRESENTATION_CHAPTERS - 1;
  return (
    <div className={`chapter ${final ? 'final' : ''}`} data-testid="chapter">
      {!final ? <div className="chapter-index">Chapter {chapter.index + 1} / {PRESENTATION_CHAPTERS - 1}</div> : null}
      <div className="chapter-title" key={chapter.title}>{final ? 'SPAXEL —' : chapter.title}</div>
      <div className="chapter-caption">{chapter.caption}</div>
      <div className="chapter-hint">Click, scroll or press any key to explore on your own</div>
    </div>
  );
}

export function ComparisonLabels() {
  const comparison = useUi((s) => s.comparison);
  if (!comparison) return null;
  return (
    <div className="compare-labels" data-testid="compare-labels">
      <div><b>Continuous geometry</b><span>Analytic surface of the hand</span></div>
      <div><b>Spaxel representation</b><span>Occupied cells of the same object</span></div>
      <i className="compare-divider" />
    </div>
  );
}

export function Toast() {
  const toast = useUi((s) => s.toast);
  if (!toast) return null;
  return <div className="toast" role="status">{toast}</div>;
}
