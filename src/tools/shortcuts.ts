import type { ViewMode } from '../state/uiStore';

export type ToolId = 'select' | 'measure';
export type KeyTarget = 'editable' | 'button' | 'other';

export interface KeyInput {
  readonly key: string;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  /** What currently has focus: a text field swallows everything, a button keeps Space for itself. */
  readonly target: KeyTarget;
}

export type ShortcutAction =
  | { readonly type: 'togglePlay' }
  | { readonly type: 'stepFrame'; readonly delta: 1 | -1 }
  | { readonly type: 'stepEvent'; readonly dir: 1 | -1 }
  | { readonly type: 'seekEdge'; readonly edge: 'start' | 'end' }
  | { readonly type: 'tool'; readonly tool: ToolId }
  | { readonly type: 'view'; readonly view: ViewMode }
  | { readonly type: 'focus' }
  | { readonly type: 'resetCamera' }
  | { readonly type: 'help' }
  | { readonly type: 'cancel' };

const VIEW_KEYS: Readonly<Record<string, ViewMode>> = { '1': 'geometry', '2': 'hybrid', '3': 'spaxels' };

/** Human-readable list shown in the shortcut help. */
export const SHORTCUT_HELP: readonly (readonly [string, string])[] = [
  ['Space', 'Play / pause'],
  ['← →', 'Step one frame'],
  ['Shift ← →', 'Previous / next event'],
  ['Home End', 'First / last recorded frame'],
  ['V', 'Select tool'],
  ['M', 'Measure tool'],
  ['1 2 3', 'Geometry / hybrid / spaxels'],
  ['F', 'Focus selection'],
  ['R', 'Reset camera'],
  ['Esc', 'Cancel measurement'],
];

export function resolveShortcut(input: KeyInput): ShortcutAction | null {
  if (input.target === 'editable' || input.ctrl || input.meta || input.alt) return null;
  switch (input.key) {
    case ' ': return input.target === 'button' ? null : { type: 'togglePlay' };
    case 'ArrowRight': return input.shift ? { type: 'stepEvent', dir: 1 } : { type: 'stepFrame', delta: 1 };
    case 'ArrowLeft': return input.shift ? { type: 'stepEvent', dir: -1 } : { type: 'stepFrame', delta: -1 };
    case 'Home': return { type: 'seekEdge', edge: 'start' };
    case 'End': return { type: 'seekEdge', edge: 'end' };
    case 'Escape': return { type: 'cancel' };
    case '?': return { type: 'help' };
    default: break;
  }
  const k = input.key.toLowerCase();
  if (k === 'v') return { type: 'tool', tool: 'select' };
  if (k === 'm') return { type: 'tool', tool: 'measure' };
  if (k === 'f') return { type: 'focus' };
  if (k === 'r') return { type: 'resetCamera' };
  const view = VIEW_KEYS[k];
  return view ? { type: 'view', view } : null;
}

/** Nearest event frame strictly after (dir 1) or before (dir -1) the current frame. `frames` must be ascending. */
export function adjacentEvent(frames: readonly number[], current: number, dir: 1 | -1): number | null {
  if (dir === 1) return frames.find((f) => f > current) ?? null;
  for (let n = frames.length - 1; n >= 0; n--) if (frames[n] < current) return frames[n];
  return null;
}
