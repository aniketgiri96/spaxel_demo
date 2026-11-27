import { engine, useEngine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import type { ViewMode } from '../state/uiStore';
import type { ResolutionMode } from '../grid/adaptive';
import { SCENARIO_LIST } from '../simulation/scenarios';
import { focusSelection, precisionZoom, setView } from '../scene/cameraBus';
import { plotIn, runConversion, toggleComparison } from './sequences';

const RES: { id: ResolutionMode; label: string; hint: string }[] = [
  { id: 'coarse', label: 'Coarse', hint: '50 mm everywhere' },
  { id: 'medium', label: 'Medium', hint: '10 mm in the interaction region' },
  { id: 'fine', label: 'Fine', hint: '2 mm at fingertip and robot contact zone' },
  { id: 'adaptive', label: 'Adaptive', hint: '>200 mm: 50 mm · <200 mm: 10 mm · <30 mm: 2 mm (with hysteresis). Zooming in refines under the cursor: 0.4 mm, 0.08 mm, then 16 µm.' },
];
const VIEWS: { id: ViewMode; label: string; key: string }[] = [
  { id: 'geometry', label: 'Geometry', key: '1' },
  { id: 'hybrid', label: 'Hybrid', key: '2' },
  { id: 'spaxels', label: 'Spaxels', key: '3' },
  { id: 'splats', label: 'Splats', key: '' },
];

/** Top row: brand, then scenario / resolution / view / camera groups and the guided sequences. Wraps instead of overlapping. */
export function Toolbar() {
  const mode = useEngine((e) => e.mode);
  const scenarioId = useEngine((e) => e.scenario.id);
  const viewMode = useUi((s) => s.viewMode);
  const comparison = useUi((s) => s.comparison);
  const sequence = useUi((s) => s.sequence);
  const set = useUi((s) => s.set);
  return (
    <div className="toolbar" data-testid="toolbar">
      <header className="brand">
        <div className="brand-mark">SPAXEL</div>
        <div className="brand-sub">Spatiotemporal Spatial Interaction Engine</div>
      </header>
      <div className="tb-group">
        <span className="tb-label">Scenario</span>
        {SCENARIO_LIST.map((s) => (
          <button key={s.id} className={`seg ${scenarioId === s.id ? 'on' : ''}`} title={s.name} data-testid={`scenario-${s.id}`} onClick={() => { engine.loadScenario(s.id, true); plotIn(); }}>
            <span className="seg-num">{s.index}</span>{s.name}
          </button>
        ))}
      </div>
      <div className="tb-group">
        <span className="tb-label">Resolution</span>
        {RES.map((r) => (
          <button key={r.id} className={`seg ${mode === r.id ? 'on' : ''}`} title={r.hint} data-testid={`res-${r.id}`} onClick={() => { engine.setMode(r.id); plotIn(); }}>{r.label}</button>
        ))}
      </div>
      <div className="tb-group">
        <span className="tb-label">View</span>
        {VIEWS.map((v) => (
          <button key={v.id} className={`seg ${viewMode === v.id && !comparison ? 'on' : ''}`} title={`${v.label} (${v.key})`} data-testid={`view-${v.id}`} onClick={() => { set({ viewMode: v.id, comparison: false }); plotIn(); }}>{v.label}</button>
        ))}
      </div>
      <div className="tb-group">
        <span className="tb-label">Camera</span>
        <button className="seg" onClick={() => setView('reset')} title="Reset camera (R)" data-testid="cam-reset">Reset</button>
        <button className="seg" onClick={() => setView('front')}>Front</button>
        <button className="seg" onClick={() => setView('side')}>Side</button>
        <button className="seg" onClick={() => setView('top')}>Top</button>
        <button className="seg" onClick={focusSelection} title="Focus the selection (F)" data-testid="cam-focus">Focus</button>
        <button className="seg" onClick={() => { engine.pause(); precisionZoom(); }} title="Zoom onto the fingertip — cells refine down to 16 µm" data-testid="cam-precision">Tip ×1000</button>
      </div>
      <div className="tb-group actions">
        <button className="btn accent" disabled={sequence === 'conversion'} onClick={() => runConversion()} data-testid="convert">Convert geometry to spaxels</button>
        <button className={`btn ${comparison ? 'on' : ''}`} onClick={toggleComparison} data-testid="compare">Compare</button>
      </div>
    </div>
  );
}
