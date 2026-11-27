/** The right dock shows one tab at a time; the tab is derived from the existing open flags in the UI store. */

export type DockTab = 'inspector' | 'history' | 'payload';

export interface DockFlags {
  readonly inspectorOpen: boolean;
  readonly historyOpen: boolean;
  readonly payloadOpen: boolean;
}

export const DOCK_TABS: readonly { readonly id: DockTab; readonly label: string }[] = [
  { id: 'inspector', label: 'Inspector' },
  { id: 'history', label: 'History' },
  { id: 'payload', label: 'Payload' },
];

export function activeDockTab(flags: DockFlags): DockTab {
  if (flags.payloadOpen) return 'payload';
  if (flags.historyOpen) return 'history';
  return 'inspector';
}

/** Store patch that opens exactly one tab. */
export function dockPatch(tab: DockTab): DockFlags {
  return { inspectorOpen: tab === 'inspector', historyOpen: tab === 'history', payloadOpen: tab === 'payload' };
}
