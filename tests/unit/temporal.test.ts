import { describe, expect, it, vi } from 'vitest';

vi.mock('idb-keyval', () => {
  const db = new Map<string, unknown>();
  return {
    get: async (k: string) => db.get(k),
    set: async (k: string, v: unknown) => { db.set(k, v); },
    del: async (k: string) => { db.delete(k); },
    keys: async () => [...db.keys()],
  };
});

import { SpaxelEngine } from '../../src/simulation/engine';
import { fingertipObservation, fingertipTransitions, cellCenterString } from '../../src/temporal/observations';
import { SessionSchema, deleteSession, listSessions, loadSession, saveSession, sessionFromEngine } from '../../src/temporal/session';
import { inspect, selectedCellKey, selectionFocus } from '../../src/inspector/inspect';
import { keyToId } from '../../src/grid/hierarchy';

const engine = new SpaxelEngine('approach');
engine.seek(520);
// A scenario in which the fingertip itself travels through cells.
const moving = new SpaxelEngine('trajectory');
moving.seek(520);

describe('observations', () => {
  it('builds a §17 observation from the recorded frame', () => {
    const obs = fingertipObservation(engine, engine.store.frame(360));
    expect(obs).not.toBeNull();
    expect(obs!.frameId).toBe(360);
    expect(obs!.timestampNs).toBe(6_000_000_000);
    expect(obs!.robotDistanceMm).toBeCloseTo(20, 2);
    expect(obs!.spaxelId).toBe(keyToId(engine.store.frame(360).fingertipCellKey!));
    expect(['ENTERED', 'OCCUPIED']).toContain(obs!.event);
  });
  it('lists fingertip cell transitions as ENTERED/EXITED pairs, most recent first', () => {
    const tr = fingertipTransitions(moving, 500, 10);
    expect(tr.length).toBeGreaterThan(0);
    expect(tr[0].frameId).toBeGreaterThanOrEqual(tr[tr.length - 1].frameId);
    expect(tr.some((t) => t.event === 'ENTERED')).toBe(true);
    expect(tr.some((t) => t.event === 'EXITED')).toBe(true);
    expect(cellCenterString(tr[0].key)).toMatch(/^-?\d+, -?\d+, -?\d+$/);
  });
});

describe('temporal store queries', () => {
  it('reports entry and exit frames of the fingertip cell', () => {
    const key = moving.store.frame(420).fingertipCellKey!;
    const iv = moving.store.cellInterval(key, 420);
    expect(iv.entry).not.toBeNull();
    expect(iv.entry!).toBeLessThanOrEqual(420);
    const n = moving.store.fingertipNeighbours(420);
    expect(n.prev).not.toBe(key);
    expect(n.prevFrame!).toBeLessThan(420);
  });
  it('rejects unrecorded frames', () => {
    expect(() => engine.store.frame(99999)).toThrow(RangeError);
  });
});

describe('inspector data', () => {
  it('fingertip selection reports live position, cell and proximity', () => {
    engine.seek(420);
    engine.setSelection({ kind: 'fingertip' });
    const d = inspect(engine);
    expect(d.heading).toBe('FINGERTIP');
    expect(d.spatial.x).toBeCloseTo(engine.view.human.fingertip.x, 6);
    expect(d.spatial.level).toBe(2);
    expect(d.proximity.distance).toBeCloseTo(10, 1);
    expect(d.occupancy.state).not.toBe('Free');
    expect(d.temporal.frameId).toBe(420);
    expect(selectedCellKey(engine)).not.toBeNull();
  });
  it('robot link selection measures distance to the human hand', () => {
    engine.setSelection({ kind: 'part', partId: 'robot.forearm.l' });
    const d = inspect(engine);
    expect(d.heading).toBe('ROBOT LINK');
    expect(d.proximity.label).toBe('Nearest human hand surface');
    expect(d.proximity.distance).toBeGreaterThan(10);
  });
  it('spaxel, group and entity selections are populated from state', () => {
    const key = engine.view.record.fingertipCellKey!;
    engine.setSelection({ kind: 'spaxel', key });
    expect(inspect(engine).spatial.spaxelId).toBe(keyToId(key));
    engine.setSelection({ kind: 'group', group: 'hand' });
    expect(inspect(engine).entity.name).toBe('Right hand');
    engine.setSelection({ kind: 'group', group: 'finger:thumb' });
    expect(inspect(engine).entity.name).toBe('Thumb');
    engine.setSelection({ kind: 'entity', entityId: 'robot' });
    expect(inspect(engine).heading).toBe('HUMANOID');
    engine.setSelection({ kind: 'entity', entityId: 'human' });
    expect(inspect(engine).proximity.distance).toBeCloseTo(10, 1);
    expect(selectionFocus(engine).distance).toBeGreaterThan(1000);
    engine.setSelection({ kind: 'fingertip' });
  });
});

describe('sessions', () => {
  it('serialises, validates, stores and reloads a recording deterministically', async () => {
    const short = new SpaxelEngine('trajectory');
    short.seek(90);
    const s = sessionFromEngine(short);
    expect(SessionSchema.safeParse(s).success).toBe(true);
    await saveSession(s);
    const list = await listSessions();
    expect(list.map((x) => x.id)).toContain(s.id);
    const loaded = await loadSession(s.id);
    const replay = new SpaxelEngine('static');
    replay.loadRecorded(loaded.name, loaded.frames, loaded.mode, loaded.robot);
    expect(replay.store.length).toBe(91);
    expect(replay.store.frame(90).fingertip.x).toBeCloseTo(short.store.frame(90).fingertip.x, 9);
    expect(replay.store.frame(90).counts).toEqual(short.store.frame(90).counts);
    await deleteSession(s.id);
    expect((await listSessions()).map((x) => x.id)).not.toContain(s.id);
  });
  it('rejects malformed sessions', () => {
    expect(SessionSchema.safeParse({ version: 1, id: 'x', name: 'bad', createdAt: '', scenarioId: 'a', mode: 'adaptive', frames: [] }).success).toBe(false);
    expect(SessionSchema.safeParse({ version: 2 }).success).toBe(false);
  });
});
