import type { Level, Vec3 } from '../spatial/types';
import { formatTimestamp } from '../spatial/units';
import { halfDiagonal, keyCenter, keyToId, packKey, resolutionOf, unpackKey, worldToIndex } from '../grid/hierarchy';
import { findActiveCellAt } from '../occupancy/occupancyEngine';
import type { ActiveCell, OccupancySnapshot } from '../occupancy/occupancyEngine';
import type { Part } from '../geometry/primitives';
import { closestPointOnShape, sdf } from '../geometry/primitives';
import { minPartDistance } from '../geometry/distance';
import { lerp } from '../geometry/vec';
import type { SpaxelEngine } from '../simulation/engine';
import { interactingHumanParts } from '../temporal/proximity';
import { fingertipCell } from '../simulation/engine';
import { materialFill } from '../occupancy/fill';

/** Builds inspector content from live engine state only (no fabricated values). */

export interface InspectorData {
  readonly heading: string;
  readonly entity: { id: string; name: string; type: string };
  readonly spatial: { x: number; y: number; z: number; level: Level; resolution: number; i: number; j: number; k: number; spaxelId: string };
  readonly occupancy: { state: 'Occupied' | 'Unknown (partial)' | 'Free'; confidence: number; fill: number; association: string };
  readonly temporal: { timestamp: string; frameId: number; prevCell: string; nextCell: string; entry: string; exit: string };
  readonly proximity: { distance: number | null; robotPoint: Vec3 | null; humanPoint: Vec3 | null; label: string };
}

function partCenter(p: Part): Vec3 {
  return p.shape.kind === 'capsule' ? lerp(p.shape.a, p.shape.b, 0.5) : p.shape.center;
}

function partsOfSelection(e: SpaxelEngine): Part[] {
  const parts = e.view.parts;
  const s = e.selection;
  switch (s.kind) {
    case 'fingertip': return parts.filter((p) => p.group === 'finger:index');
    case 'entity': return parts.filter((p) => p.entityId === s.entityId);
    case 'group': return parts.filter((p) => p.group === s.group);
    case 'part': return parts.filter((p) => p.id === s.partId);
    case 'spaxel': return [];
  }
}

/** Reference point of the selection (fingertip surface point, distal tip of a finger, palm centre, link centre…). */
export function selectionPoint(e: SpaxelEngine): Vec3 {
  const s = e.selection;
  const v = e.view;
  switch (s.kind) {
    case 'fingertip': return v.human.fingertip;
    case 'spaxel': return keyCenter(s.key);
    case 'entity': {
      const torso = v.parts.find((p) => p.id === (s.entityId === 'human' ? 'human.torso' : 'robot.torso'));
      return torso ? partCenter(torso) : v.human.fingertip;
    }
    case 'group': {
      if (s.group === 'hand') return v.human.palmCenter;
      const sel = partsOfSelection(e);
      const distal = sel.find((p) => p.id.endsWith('.distal'));
      if (distal && distal.shape.kind === 'capsule') return distal.shape.b;
      return sel.length ? partCenter(sel[Math.floor(sel.length / 2)]) : v.human.fingertip;
    }
    case 'part': {
      const p = v.parts.find((q) => q.id === s.partId);
      return p ? partCenter(p) : v.human.fingertip;
    }
  }
}

export function selectionFocus(e: SpaxelEngine): { point: Vec3; distance: number } {
  const s = e.selection;
  const point = selectionPoint(e);
  const distance = s.kind === 'fingertip' || s.kind === 'spaxel' ? 190 : s.kind === 'entity' ? 1900 : s.kind === 'group' ? 420 : 520;
  return { point, distance };
}

function describe(e: SpaxelEngine): { id: string; name: string; type: string; heading: string } {
  const s = e.selection;
  const v = e.view;
  switch (s.kind) {
    case 'fingertip': return { id: 'human.hand.r.index.tip', name: 'Human index fingertip', type: 'Articulated finger · tracked point', heading: 'FINGERTIP' };
    case 'entity': return s.entityId === 'human'
      ? { id: 'human', name: 'Human', type: 'Entity · procedural body', heading: 'HUMAN' }
      : { id: 'robot', name: 'Humanoid robot', type: 'Entity · procedural humanoid', heading: 'HUMANOID' };
    case 'group': {
      if (s.group === 'hand') return { id: 'human.hand.r', name: 'Right hand', type: 'Articulated hand · 16 links', heading: 'HAND' };
      const finger = s.group.replace('finger:', '');
      const name = `${finger.charAt(0).toUpperCase()}${finger.slice(1)}${finger === 'thumb' ? '' : ' finger'}`;
      return { id: `human.hand.r.${finger}`, name, type: 'Finger · 3 phalanges', heading: 'FINGER' };
    }
    case 'part': {
      const p = v.parts.find((q) => q.id === s.partId);
      return { id: s.partId, name: p?.name ?? s.partId, type: p?.entityId === 'robot' ? 'Robot link' : 'Human body part', heading: p?.entityId === 'robot' ? 'ROBOT LINK' : 'BODY PART' };
    }
    case 'spaxel': return { id: keyToId(s.key), name: 'Spatial cell', type: 'Spaxel', heading: 'SPAXEL' };
  }
}

function cellForPoint(e: SpaxelEngine, p: Vec3): ActiveCell | null {
  const snap = { cells: e.view.cells } as unknown as OccupancySnapshot;
  return findActiveCellAt(snap, p);
}

/** Key of the cell the current selection refers to in the displayed (possibly re-voxelized) view. */
export function selectedCellKey(e: SpaxelEngine): number | null {
  const s = e.selection;
  if (s.kind === 'spaxel') return s.key;
  if (s.kind === 'fingertip') return fingertipCell(e.view.cells, e.view.human)?.key ?? null;
  return cellForPoint(e, selectionPoint(e))?.key ?? null;
}

const fmtCell = (key: number | null) => (key === null ? '—' : keyToId(key));
const fmtFrame = (e: SpaxelEngine, f: number | null) => (f === null ? '—' : `${formatTimestamp(e.store.frame(f).tNs)} · f${f}`);

export function inspect(e: SpaxelEngine): InspectorData {
  const v = e.view;
  const f = v.frameId;
  const d = describe(e);
  const s = e.selection;
  const point = selectionPoint(e);

  let cell: ActiveCell | null;
  let cellKey: number;
  if (s.kind === 'spaxel') {
    cell = v.cells.get(s.key) ?? null;
    cellKey = s.key;
  } else if (s.kind === 'fingertip') {
    cell = fingertipCell(v.cells, v.human);
    cellKey = cell?.key ?? (() => { const ix = worldToIndex(point, 0); return packKey(0, ix.i, ix.j, ix.k); })();
  } else {
    cell = cellForPoint(e, point);
    cellKey = cell?.key ?? (() => { const ix = worldToIndex(point, 0); return packKey(0, ix.i, ix.j, ix.k); })();
  }
  const u = unpackKey(cellKey);
  const center = keyCenter(cellKey);
  const shown = s.kind === 'spaxel' ? center : point;

  let state: InspectorData['occupancy']['state'] = 'Free';
  let confidence = 1;
  let fill = 0;
  let association = 'None';
  if (cell) {
    const hd = halfDiagonal(cell.level);
    confidence = Math.min(1, Math.max(0, 0.5 - cell.sdf / (2 * hd)));
    fill = materialFill(cell, v.parts);
    state = fill >= 0.5 ? 'Occupied' : 'Unknown (partial)';
    const part = v.parts[cell.partIndex];
    const both = cell.entityMask === 3;
    association = part ? `${part.entityId === 'human' ? 'Human' : 'Robot'} · ${part.name}${both ? ' · shared with other entity' : ''}` : 'Unknown';
  }

  // Temporal neighbourhood
  let prevCell = '—', nextCell = '—', entry = '—', exit = '—';
  if (s.kind === 'fingertip') {
    const n = e.store.fingertipNeighbours(f);
    prevCell = n.prev !== null ? `${fmtCell(n.prev)} @ ${fmtFrame(e, n.prevFrame)}` : '—';
    nextCell = n.next !== null ? `${fmtCell(n.next)} @ ${fmtFrame(e, n.nextFrame)}` : '—';
  }
  if (!v.recomputed && (cell || s.kind === 'spaxel')) {
    const iv = e.store.cellInterval(cellKey, f);
    entry = fmtFrame(e, iv.entry);
    exit = iv.exit !== null ? fmtFrame(e, iv.exit) : cell ? 'Still occupied' : '—';
  } else if (v.recomputed) {
    entry = 'n/a · re-voxelized view';
    exit = 'n/a · re-voxelized view';
  }

  // Proximity
  let prox: InspectorData['proximity'] = { distance: null, robotPoint: null, humanPoint: null, label: 'Nearest robot surface' };
  const robotParts = v.robot.parts;
  if (s.kind === 'spaxel') {
    let best = Infinity, bestPart: Part | null = null;
    for (const p of robotParts) { const dd = sdf(p.shape, center); if (dd < best) { best = dd; bestPart = p; } }
    prox = { distance: Math.max(0, best), robotPoint: bestPart ? closestPointOnShape(bestPart.shape, center) : null, humanPoint: null, label: 'Cell centre → nearest robot surface' };
  } else if (s.kind === 'entity' && s.entityId === 'human') {
    const r = v.record.proximity;
    prox = { distance: r.distanceMm, robotPoint: r.robotPoint, humanPoint: r.humanPoint, label: 'Nearest robot surface' };
  } else {
    const sel = partsOfSelection(e);
    const isRobot = sel.length > 0 && sel[0].entityId === 'robot';
    const r = isRobot ? minPartDistance(sel, interactingHumanParts(v.human.parts)) : minPartDistance(sel, robotParts);
    if (r) {
      prox = isRobot
        ? { distance: Math.max(0, r.distance), robotPoint: r.pointA, humanPoint: r.pointB, label: 'Nearest human hand surface' }
        : { distance: Math.max(0, r.distance), robotPoint: r.pointB, humanPoint: r.pointA, label: 'Nearest robot surface' };
    }
  }

  return {
    heading: d.heading,
    entity: { id: d.id, name: d.name, type: d.type },
    spatial: { x: shown.x, y: shown.y, z: shown.z, level: u.level, resolution: resolutionOf(u.level), i: u.i, j: u.j, k: u.k, spaxelId: keyToId(cellKey) },
    occupancy: { state, confidence, fill, association },
    temporal: { timestamp: formatTimestamp(v.record.tNs), frameId: f, prevCell, nextCell, entry, exit },
    proximity: prox,
  };
}
