import { LEVELS_DESC } from '../spatial/units';
import { packKeyOrNull, resolutionOf, unpackKey } from '../grid/hierarchy';
import type { ActiveCell } from './occupancyEngine';
import { materialFill } from './fill';
import type { Part } from '../geometry/primitives';

const FACES: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const ACROSS_MM = 0.01;

function cellAt(cells: ReadonlyMap<number, ActiveCell>, x: number, y: number, z: number): ActiveCell | undefined {
  for (const level of LEVELS_DESC) {
    const r = resolutionOf(level);
    const key = packKeyOrNull(level, Math.floor(x / r), Math.floor(y / r), Math.floor(z / r));
    const c = key === null ? undefined : cells.get(key);
    if (c) return c;
  }
  return undefined;
}

/**
 * Air filter rule: a mostly-air cell (fill below the threshold) is removed only when a fuller cell of the
 * same body part sits directly across one of its faces — i.e. it is skin over that part's more solid core.
 * A low-fill cell with no such neighbour is the only representation of a thin part (an arm or neck in
 * 50 mm cells) and is kept. Every part that loses a cell therefore keeps at least one, so filtering air
 * never deletes a body part.
 */
export function isAirFiltered(cells: ReadonlyMap<number, ActiveCell>, cell: ActiveCell, threshold: number, parts: readonly Part[]): boolean {
  if (threshold <= 0 || materialFill(cell, parts) >= threshold) return false;
  const u = unpackKey(cell.key);
  const r = resolutionOf(u.level);
  const cx = (u.i + 0.5) * r, cy = (u.j + 0.5) * r, cz = (u.k + 0.5) * r;
  const d = r / 2 + ACROSS_MM;
  for (const [fx, fy, fz] of FACES) {
    const n = cellAt(cells, cx + fx * d, cy + fy * d, cz + fz * d);
    if (n && n.partIndex === cell.partIndex && materialFill(n, parts) >= threshold) return true;
  }
  return false;
}
