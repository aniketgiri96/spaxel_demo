import { useEffect, useState } from 'react';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { deleteSession, listSessions, loadSession, saveSession, sessionFromEngine } from '../temporal/session';
import type { SessionSummary } from '../temporal/session';

/** Save / load recorded sessions in IndexedDB. */
export function SessionMenu() {
  const open = useUi((s) => s.sessionsOpen);
  const set = useUi((s) => s.set);
  const notify = useUi((s) => s.notify);
  const [items, setItems] = useState<SessionSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => listSessions().then(setItems).catch((e: unknown) => setError(String(e)));
  useEffect(() => { if (open) void refresh(); }, [open]);
  if (!open) return null;

  const save = async () => {
    try {
      await saveSession(sessionFromEngine(engine));
      notify('Session saved to this browser (IndexedDB).');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const load = async (id: string) => {
    try {
      const s = await loadSession(id);
      engine.loadRecorded(s.name, s.frames, s.mode, s.robot);
      notify(`Loaded “${s.name}” — ${s.frames.length} frames reconstructed.`);
      set({ sessionsOpen: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async (id: string) => {
    await deleteSession(id);
    await refresh();
  };

  return (
    <aside className="panel sessions" data-testid="sessions-panel">
      <header className="panel-head">
        <div>
          <div className="eyebrow">Saved sessions</div>
          <div className="panel-title">Local recordings</div>
        </div>
        <button className="icon-btn" onClick={() => set({ sessionsOpen: false })}>×</button>
      </header>
      <button className="btn accent wide" onClick={save}>Save current recording ({engine.store.length} frames)</button>
      {error ? <p className="error">{error}</p> : null}
      <ul className="session-list">
        {items.length === 0 ? <li className="hint">No saved sessions yet.</li> : null}
        {items.map((s) => (
          <li key={s.id}>
            <div><div>{s.name}</div><div className="hint">{s.frames} frames</div></div>
            <div className="row-actions">
              <button className="btn" onClick={() => load(s.id)}>Load</button>
              <button className="icon-btn" title="Delete" onClick={() => remove(s.id)}>×</button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
