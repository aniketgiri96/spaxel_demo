import type { ReactNode } from 'react';
import { useUi } from '../state/uiStore';
import { useTools } from '../state/toolStore';
import { dockPatch } from '../tools/dock';
import { Icon } from './Icon';
import { useDockOpen } from './Hud';
import { startIntro } from './sequences';

interface RailItem {
  readonly id: string;
  /** Shown in the key badge: the real keyboard shortcut where one exists, otherwise an icon. */
  readonly badge: ReactNode;
  readonly label: string;
  readonly active?: boolean;
  readonly run: () => void;
}

/** Left rail in the original style. A letter in a badge is a working shortcut; other entries show an icon. */
export function Rail() {
  const set = useUi((s) => s.set);
  const controlsOpen = useUi((s) => s.controlsOpen);
  const sessionsOpen = useUi((s) => s.sessionsOpen);
  const legendOpen = useUi((s) => s.legendOpen);
  const tool = useTools((s) => s.tool);
  const setTool = useTools((s) => s.setTool);
  const helpOpen = useTools((s) => s.helpOpen);
  const toggleHelp = useTools((s) => s.toggleHelp);
  const dockOpen = useDockOpen();
  const items: RailItem[] = [
    { id: 'tool-select', badge: 'V', label: 'Select and probe', active: tool === 'select', run: () => setTool('select') },
    { id: 'tool-measure', badge: 'M', label: 'Measure', active: tool === 'measure', run: () => setTool('measure') },
    { id: 'open-controls', badge: <Icon name="jog" />, label: 'Fingertip control', active: controlsOpen, run: () => set({ controlsOpen: !controlsOpen }) },
    { id: 'open-sheet', badge: <Icon name="table" />, label: 'Spatial inspector', active: dockOpen, run: () => set(dockOpen ? { inspectorOpen: false, historyOpen: false, payloadOpen: false } : dockPatch('inspector')) },
    { id: 'open-legend', badge: 'L', label: 'Layers and cell counts', active: legendOpen, run: () => set({ legendOpen: !legendOpen }) },
    { id: 'open-sessions', badge: <Icon name="save" />, label: 'Sessions', active: sessionsOpen, run: () => set({ sessionsOpen: !sessionsOpen }) },
    { id: 'open-help', badge: '?', label: 'Shortcuts', active: helpOpen, run: toggleHelp },
    { id: 'replay-intro', badge: <Icon name="home" />, label: 'Introduction', run: startIntro },
  ];
  return (
    <nav className="rail" aria-label="Tools">
      {items.map((it) => (
        <button key={it.id} className={`rail-item ${it.active ? 'on' : ''}`} aria-pressed={it.active} aria-label={it.label} title={it.label} onClick={it.run} data-testid={it.id}>
          <span className="rail-key">{it.badge}</span>
          <span className="rail-label">{it.label}</span>
        </button>
      ))}
    </nav>
  );
}
