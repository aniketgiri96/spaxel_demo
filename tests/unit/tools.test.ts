import { describe, expect, it } from 'vitest';
import { clampToStep, decimalsFor, parseNumber, scrubValue, stepFor } from '../../src/tools/numberField';
import { closestParamOnAxis, formatLength, measureBetween } from '../../src/tools/measure';
import { cellPixels, mmPerPixel, niceScale } from '../../src/tools/scaleBar';
import { adjacentEvent, resolveShortcut } from '../../src/tools/shortcuts';
import { distanceToY, frameAtX, yToDistance } from '../../src/tools/timelineGraph';
import { activeDockTab, dockPatch } from '../../src/tools/dock';
import { isCellShown, pickCell, probeReadout } from '../../src/tools/probe';
import { SpaxelEngine } from '../../src/simulation/engine';
import { keyCenter, packKey } from '../../src/grid/hierarchy';

const NO_MODS = { shift: false, alt: false };

describe('number field', () => {
  it('parses plain numbers, decimal commas and unit suffixes', () => {
    expect(parseNumber('216.35')).toBe(216.35);
    expect(parseNumber('  -12,5 mm ')).toBe(-12.5);
    expect(parseNumber('40%')).toBe(40);
    expect(parseNumber('+3')).toBe(3);
  });
  it('rejects text that is not a number', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('1.2.3')).toBeNull();
    expect(parseNumber('Infinity')).toBeNull();
  });
  it('refines the step tenfold with Shift and a hundredfold with Alt', () => {
    expect(stepFor(1, NO_MODS)).toBe(1);
    expect(stepFor(1, { shift: true, alt: false })).toBeCloseTo(0.1, 12);
    expect(stepFor(1, { shift: false, alt: true })).toBeCloseTo(0.01, 12);
  });
  it('clamps to the range and removes floating point noise', () => {
    expect(clampToStep(300, { min: -160, max: 260, decimals: 2 })).toBe(260);
    expect(clampToStep(-999, { min: -160, max: 260, decimals: 2 })).toBe(-160);
    expect(clampToStep(0.1 + 0.2, { min: 0, max: 1, decimals: 2 })).toBe(0.3);
  });
  it('scrubs one step per pixel from the starting value', () => {
    expect(scrubValue(100, 12, 0.5, NO_MODS)).toBe(106);
    expect(scrubValue(100, -30, 1, { shift: true, alt: false })).toBeCloseTo(97, 9);
  });
  it('derives the decimals needed to show a step', () => {
    expect(decimalsFor(1)).toBe(0);
    expect(decimalsFor(0.5)).toBe(1);
    expect(decimalsFor(0.01)).toBe(2);
  });
});

describe('measurement', () => {
  it('returns the distance and per-axis deltas between two points', () => {
    const m = measureBetween({ x: 1, y: 2, z: 3 }, { x: 4, y: 6, z: 3 });
    expect(m.distance).toBe(5);
    expect([m.dx, m.dy, m.dz]).toEqual([3, 4, 0]);
  });
  it('formats lengths in the unit that keeps the digits meaningful', () => {
    expect(formatLength(1234.5)).toBe('1.2345 m');
    expect(formatLength(12.345)).toBe('12.35 mm');
    expect(formatLength(0.9)).toBe('900 µm');
    expect(formatLength(0.0164)).toBe('16.4 µm');
    expect(formatLength(0)).toBe('0.00 mm');
  });
  it('finds the axis parameter closest to a pointer ray', () => {
    // Ray along -Z through x = 7 crosses the X axis at t = 7.
    const t = closestParamOnAxis({ x: 7, y: 0, z: 50 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(t).toBeCloseTo(7, 9);
  });
  it('returns null when the ray is parallel to the axis', () => {
    expect(closestParamOnAxis({ x: 0, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });
});

describe('scale bar', () => {
  it('computes millimetres per pixel from the perspective frustum', () => {
    // fov 90° → visible height = 2 × distance.
    expect(mmPerPixel(90, 500, 1000)).toBeCloseTo(1, 9);
  });
  it('picks a 1-2-5 length close to the target width', () => {
    expect(niceScale(1, 120)).toEqual({ lengthMm: 100, widthPx: 100 });
    expect(niceScale(0.03, 120)).toEqual({ lengthMm: 2, widthPx: 2 / 0.03 });
    expect(niceScale(7, 120).lengthMm).toBe(500);
  });
  it('reports how many pixels a cell edge covers', () => {
    expect(cellPixels(2, 0.25)).toBe(8);
  });
});

describe('keyboard shortcuts', () => {
  const key = (k: string, extra: Partial<Parameters<typeof resolveShortcut>[0]> = {}) =>
    resolveShortcut({ key: k, shift: false, ctrl: false, meta: false, alt: false, target: 'other', ...extra });
  it('maps transport keys', () => {
    expect(key(' ')).toEqual({ type: 'togglePlay' });
    expect(key('ArrowRight')).toEqual({ type: 'stepFrame', delta: 1 });
    expect(key('ArrowLeft')).toEqual({ type: 'stepFrame', delta: -1 });
    expect(key('ArrowRight', { shift: true })).toEqual({ type: 'stepEvent', dir: 1 });
    expect(key('Home')).toEqual({ type: 'seekEdge', edge: 'start' });
  });
  it('maps tool, view and camera keys case-insensitively', () => {
    expect(key('m')).toEqual({ type: 'tool', tool: 'measure' });
    expect(key('V')).toEqual({ type: 'tool', tool: 'select' });
    expect(key('2')).toEqual({ type: 'view', view: 'hybrid' });
    expect(key('f')).toEqual({ type: 'focus' });
    expect(key('Escape')).toEqual({ type: 'cancel' });
  });
  it('ignores keys typed into fields and browser chords', () => {
    expect(key('m', { target: 'editable' })).toBeNull();
    expect(key('r', { ctrl: true })).toBeNull();
    expect(key(' ', { target: 'button' })).toBeNull();
    expect(key('ArrowRight', { target: 'button' })).toEqual({ type: 'stepFrame', delta: 1 });
  });
  it('finds the neighbouring event frame in either direction', () => {
    const frames = [10, 120, 300, 420];
    expect(adjacentEvent(frames, 120, 1)).toBe(300);
    expect(adjacentEvent(frames, 121, -1)).toBe(120);
    expect(adjacentEvent(frames, 420, 1)).toBeNull();
    expect(adjacentEvent(frames, 5, -1)).toBeNull();
  });
});

describe('timeline graph', () => {
  it('maps distance to y on a square-root scale that expands the near range', () => {
    expect(distanceToY(0, 100, 225)).toBe(100);
    expect(distanceToY(225, 100, 225)).toBe(0);
    expect(distanceToY(999, 100, 225)).toBe(0);
    // 10 mm of 225 mm is 4% linearly, but ~21% of the graph height here.
    expect(100 - distanceToY(10, 100, 225)).toBeCloseTo(21.08, 1);
  });
  it('inverts back to distance', () => {
    expect(yToDistance(distanceToY(50, 80, 225), 80, 225)).toBeCloseTo(50, 9);
  });
  it('converts a pointer x to a clamped frame', () => {
    expect(frameAtX(50, 100, 780)).toBe(390);
    expect(frameAtX(-20, 100, 780)).toBe(0);
    expect(frameAtX(500, 100, 780)).toBe(780);
  });
});

describe('dock tabs', () => {
  it('derives the active tab from the open flags', () => {
    expect(activeDockTab({ inspectorOpen: true, historyOpen: false, payloadOpen: false })).toBe('inspector');
    expect(activeDockTab({ inspectorOpen: true, historyOpen: true, payloadOpen: false })).toBe('history');
    expect(activeDockTab({ inspectorOpen: true, historyOpen: true, payloadOpen: true })).toBe('payload');
  });
  it('opens exactly one tab', () => {
    expect(dockPatch('history')).toEqual({ inspectorOpen: false, historyOpen: true, payloadOpen: false });
    expect(dockPatch('inspector')).toEqual({ inspectorOpen: true, historyOpen: false, payloadOpen: false });
  });
});

describe('cell picking', () => {
  const near = { key: packKey(1, 3, 0, 0), level: 1 as const };
  const far = { key: packKey(1, 0, 0, 0), level: 1 as const };
  const cells = [far, near];
  const towardMinusX = { x: -1, y: 0, z: 0 };
  it('returns the first cell the ray enters with the entry point and face normal', () => {
    const hit = pickCell(cells, { x: 100, y: 5, z: 5 }, towardMinusX);
    expect(hit?.key).toBe(near.key);
    expect(hit?.t).toBeCloseTo(60, 9);
    expect(hit?.point).toEqual({ x: 40, y: 5, z: 5 });
    expect(hit?.normal).toEqual({ x: 1, y: 0, z: 0 });
  });
  it('skips cells rejected by the filter', () => {
    const hit = pickCell(cells, { x: 100, y: 5, z: 5 }, towardMinusX, (c) => c.key !== near.key);
    expect(hit?.key).toBe(far.key);
    expect(hit?.t).toBeCloseTo(90, 9);
  });
  it('returns null when the ray passes beside every cell or points away', () => {
    expect(pickCell(cells, { x: 100, y: 50, z: 5 }, towardMinusX)).toBeNull();
    expect(pickCell(cells, { x: 100, y: 5, z: 5 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });
  it('handles oblique rays', () => {
    const d = Math.SQRT1_2;
    const hit = pickCell([far], { x: 5, y: 20, z: -15 }, { x: 0, y: -d, z: d });
    expect(hit?.key).toBe(far.key);
    expect(hit?.normal).toEqual({ x: 0, y: 0, z: -1 });
    expect(hit?.point.z).toBeCloseTo(0, 9);
  });
});

describe('cell visibility', () => {
  const view = new SpaxelEngine('approach').view;
  const all = { showInterior: true, showRobotCells: true, showBodyCells: true, airFilter: 0, isolateLevel: null, solid: true };
  const shown = (f: typeof all | (Omit<typeof all, 'isolateLevel'> & { isolateLevel: 0 | 1 | null })) =>
    [...view.cells.values()].filter((c) => isCellShown(c, view.cells, view.parts, f));
  it('shows every cell with all layers on', () => {
    expect(shown(all).length).toBe(view.cells.size);
  });
  it('hides robot cells when the robot layer is off', () => {
    const cells = shown({ ...all, showRobotCells: false });
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.every((c) => view.parts[c.partIndex].entityId === 'human')).toBe(true);
  });
  it('isolates one grid level', () => {
    const cells = shown({ ...all, isolateLevel: 1 });
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.every((c) => c.level === 1)).toBe(true);
  });
});

describe('probe readout', () => {
  const engine = new SpaxelEngine('approach');
  it('describes an occupied cell with its entity, fill and distance to the other entity', () => {
    const key = engine.view.record.fingertipCellKey;
    if (key === null) throw new Error('fingertip cell missing');
    const r = probeReadout(engine.view, key, keyCenter(key));
    expect(r.id).toMatch(/^L\d:-?\d+:-?\d+:-?\d+$/);
    expect(r.state).not.toBe('Free');
    expect(r.owner).toContain('Human');
    expect(r.fill).toBeGreaterThan(0);
    expect(r.otherLabel).toBe('to robot');
    expect(r.otherDistance).toBeGreaterThan(100);
  });
  it('describes a point in empty space as free', () => {
    const r = probeReadout(engine.view, null, { x: 900, y: 1900, z: 400 });
    expect(r.state).toBe('Free');
    expect(r.id).toBeNull();
    expect(r.fill).toBe(0);
  });
});
