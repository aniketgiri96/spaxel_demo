import { useEffect } from 'react';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { useTools } from '../state/toolStore';
import { focusSelection, setView } from '../scene/cameraBus';
import { resolveShortcut } from '../tools/shortcuts';
import type { KeyTarget, ShortcutAction } from '../tools/shortcuts';
import { seekEdge, stepEvent, stepFrame } from './Timeline';

function targetKind(target: EventTarget | null): KeyTarget {
  if (!(target instanceof HTMLElement)) return 'other';
  if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return 'editable';
  return target.tagName === 'BUTTON' ? 'button' : 'other';
}

function perform(action: ShortcutAction): void {
  const tools = useTools.getState();
  switch (action.type) {
    case 'togglePlay': if (engine.playing) engine.pause(); else engine.play(); break;
    case 'stepFrame': stepFrame(action.delta); break;
    case 'stepEvent': stepEvent(action.dir); break;
    case 'seekEdge': seekEdge(action.edge); break;
    case 'tool': tools.setTool(action.tool); break;
    case 'view': useUi.getState().set({ viewMode: action.view, comparison: false }); break;
    case 'focus': focusSelection(); break;
    case 'resetCamera': setView('reset'); break;
    case 'help': tools.toggleHelp(); break;
    case 'cancel':
      if (tools.pending) tools.cancelPending();
      else if (tools.tool !== 'select') tools.setTool('select');
      break;
  }
}

/** Global keyboard shortcuts for the main workspace (inactive during the intro and guided sequences). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      if (ui.phase !== 'main' || ui.sequence !== 'none') return;
      const action = resolveShortcut({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, target: targetKind(e.target) });
      if (!action) return;
      e.preventDefault();
      perform(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
