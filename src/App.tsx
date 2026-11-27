import { useEffect } from 'react';
import { SpaxelCanvas } from './scene/SpaxelCanvas';
import { Toolbar } from './ui/Toolbar';
import { Rail } from './ui/Rail';
import { Timeline } from './ui/Timeline';
import { ControlsPanel } from './ui/ControlsPanel';
import { SessionMenu } from './ui/SessionMenu';
import { Dock, Hud, useDockOpen } from './ui/Hud';
import { HelpCard, Legend, MeasureList, ProbeTip, ScaleBar } from './ui/ViewportOverlays';
import { ComparisonLabels, IntroOverlay, PresentationOverlay, Toast } from './ui/Overlays';
import { useUi } from './state/uiStore';
import type { ViewMode } from './state/uiStore';
import { useTools } from './state/toolStore';
import { startIntro } from './ui/sequences';
import { useShortcuts } from './ui/useShortcuts';

/**
 * The 3D view fills the window and the floating glass panels sit on top of it. The panels are placed by
 * a grid (`.chrome`) rather than fixed pixel offsets, so they keep the original look but cannot overlap
 * each other at any window size.
 */
/** The four ways to look at the same scene, always one click away. */
const QUICK_VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'geometry', label: 'Real room' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'spaxels', label: 'Spaxels' },
  { id: 'splats', label: 'Splats' },
];

export default function App() {
  const phase = useUi((s) => s.phase);
  const comparison = useUi((s) => s.comparison);
  const legendOpen = useUi((s) => s.legendOpen);
  const advancedOpen = useUi((s) => s.advancedOpen);
  const viewMode = useUi((s) => s.viewMode);
  const airFilter = useUi((s) => s.airFilter);
  const setUi = useUi((s) => s.set);
  const tool = useTools((s) => s.tool);
  const dockOpen = useDockOpen();
  useShortcuts();
  useEffect(() => {
    const t = setTimeout(startIntro, 50);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className={`app phase-${phase} tool-${tool} ${comparison ? 'comparing' : ''} ${advancedOpen ? '' : 'simple'}`}>
      <div className="viewport"><SpaxelCanvas /></div>
      <IntroOverlay />
      <ComparisonLabels />
      {phase === 'main' ? (
        <div className="chrome">
          <Toolbar />
          <div className="left-col">
            <Rail />
            <Hud />
            {legendOpen ? <Legend /> : null}
          </div>
          <div className="float-stack">
            <ControlsPanel />
            <MeasureList />
            <SessionMenu />
            <HelpCard />
          </div>
          <ScaleBar />
          {dockOpen ? <Dock /> : null}
          <Timeline />
          <div className="quick" data-testid="quick-bar">
            <div className="quick-group" role="group" aria-label="View">
              {QUICK_VIEWS.map((v) => (
                <button key={v.id} className={`seg ${viewMode === v.id && !comparison ? 'on' : ''}`} onClick={() => setUi({ viewMode: v.id, comparison: false })} data-testid={`quick-view-${v.id}`}>{v.label}</button>
              ))}
            </div>
            <label className="quick-group quick-air" title="Hide mostly-air surface cells of the person and the robot">
              <span>Air filter</span>
              <input type="range" min={0} max={95} step={5} value={Math.round(airFilter * 100)} onChange={(e) => setUi({ airFilter: Number(e.target.value) / 100 })} data-testid="quick-air-filter" />
              <span className="mono">{airFilter > 0 ? `${Math.round(airFilter * 100)}%` : 'off'}</span>
            </label>
            <button className={`btn ${advancedOpen ? 'on' : ''}`} onClick={() => setUi({ advancedOpen: !advancedOpen })} aria-pressed={advancedOpen} data-testid="open-advanced">Advanced</button>
          </div>
        </div>
      ) : null}
      <ProbeTip />
      <PresentationOverlay />
      <Toast />
    </div>
  );
}
