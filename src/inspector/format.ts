import type { Vec3 } from '../spatial/types';

export const mm = (n: number | null | undefined, digits = 1): string => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n.toFixed(digits)} mm`);
export const num = (n: number, digits = 1): string => n.toFixed(digits);
export const vec = (p: Vec3 | null): string => (p ? `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}` : '—');
