import { engine, useEngine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { JOG_STEPS_MM, useTools } from '../state/toolStore';
import type { Vec3 } from '../spatial/types';
import { NumberField } from './NumberField';

type Axis = 'x' | 'y' | 'z';
const AXES: readonly Axis[] = ['x', 'y', 'z'];
const RANGES: Record<Axis, [number, number]> = { x: [-160, 260], y: [1000, 1460], z: [-120, 330] };
const FIELD_DECIMALS = 2;

/** Jog panel for the fingertip: exact world coordinates in millimetres, with a selectable step. */
export function ControlsPanel() {
  const open = useUi((s) => s.controlsOpen);
  const set = useUi((s) => s.set);
  const scenarioId = useEngine((e) => e.scenario.id);
  const jogStep = useTools((s) => s.jogStep);
  const setJogStep = useTools((s) => s.setJogStep);

  if (!open) return null;

  /** The commanded position while jogging, otherwise wherever the scenario has the fingertip. */
  const target = (): Vec3 => (engine.fingertipTarget && scenarioId === 'manual' ? engine.fingertipTarget : engine.view.human.fingertip);
  const setAxis = (a: Axis, value: number) => engine.setManualTarget({ ...target(), [a]: value });

  return (
    <aside className="panel controls" data-testid="controls-panel">
      <header className="panel-head">
        <div className="panel-title">Fingertip position</div>
        <button className="icon-btn" aria-label="Close" onClick={() => set({ controlsOpen: false })}>×</button>
      </header>
      <div className="jog" role="group" aria-label="Jog step">
        <span className="field-label">Step</span>
        <div className="seg-group">
          {JOG_STEPS_MM.map((s) => (
            <button key={s} className={`seg mono ${s === jogStep ? 'on' : ''}`} aria-pressed={s === jogStep} data-testid={`jog-${s}`} onClick={() => setJogStep(s)}>{s}</button>
          ))}
        </div>
        <span className="nf-unit">mm</span>
      </div>
      {AXES.map((a) => (
        <NumberField
          key={a}
          label={a.toUpperCase()}
          name={`Fingertip ${a.toUpperCase()}`}
          unit="mm"
          labelClass={`ax-${a}`}
          read={() => target()[a]}
          onCommit={(v) => setAxis(a, v)}
          min={RANGES[a][0]}
          max={RANGES[a][1]}
          step={jogStep}
          decimals={FIELD_DECIMALS}
          steppers
          testId={`field-${a}`}
        />
      ))}
      <p className="hint">Type a value, press ↑ ↓, or drag an axis letter. Shift steps ×0.1, Alt ×0.01. In 3D, drag an arrow to move along one axis or the ring to move freely. Motion stops at the robot surface.</p>
      <button className="btn wide" onClick={() => engine.loadScenario('approach', true)}>Run automatic approach</button>
    </aside>
  );
}
