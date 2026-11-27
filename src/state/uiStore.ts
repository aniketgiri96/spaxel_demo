import { create } from 'zustand';

export type ViewMode = 'geometry' | 'hybrid' | 'spaxels' | 'splats';
export type Phase = 'intro' | 'main';

export interface UiState {
  phase: Phase;
  viewMode: ViewMode;
  showInterior: boolean;
  showRobotCells: boolean;
  showBodyCells: boolean;
  showTrajectory: boolean;
  showFreeCells: boolean;
  /** Hide cells whose material fill is below this fraction (0 = show all occupied cells). */
  airFilter: number;
  comparison: boolean;
  inspectorOpen: boolean;
  /** Layers / cell-count legend (hidden by default to keep the viewport clear). */
  legendOpen: boolean;
  /** Shows the full toolbar and tool rail; off by default so the investor view stays clean. */
  advancedOpen: boolean;
  historyOpen: boolean;
  payloadOpen: boolean;
  controlsOpen: boolean;
  sessionsOpen: boolean;
  sequence: 'none' | 'intro' | 'conversion' | 'presentation';
  chapter: { index: number; title: string; caption: string } | null;
  toast: string | null;
  set: (patch: Partial<Omit<UiState, 'set' | 'notify'>>) => void;
  notify: (msg: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useUi = create<UiState>((set) => ({
  phase: 'intro',
  viewMode: 'spaxels',
  showInterior: false,
  showRobotCells: true,
  showBodyCells: true,
  showTrajectory: true,
  showFreeCells: false,
  airFilter: 0,
  comparison: false,
  inspectorOpen: false,
  legendOpen: false,
  advancedOpen: false,
  historyOpen: false,
  payloadOpen: false,
  controlsOpen: false,
  sessionsOpen: false,
  sequence: 'none',
  chapter: null,
  toast: null,
  set: (patch) => set(patch),
  notify: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = setTimeout(() => set({ toast: null }), 2600);
  },
}));
