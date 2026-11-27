import { z } from 'zod';
import { get, set, del, keys } from 'idb-keyval';
import type { HumanPoseInput } from '../simulation/human';
import type { SpaxelEngine } from '../simulation/engine';

/** Optional IndexedDB persistence of recorded sessions (pose inputs + settings), validated with Zod on load. */

const coord = z.number().finite().min(-4000).max(4000);
const vec3 = z.object({ x: coord, y: coord, z: coord });
const joint = z.number().finite().min(-Math.PI).max(Math.PI);
const finger = z.tuple([joint, joint, joint]);
const curls = z.tuple([finger, finger, finger, finger, finger]);
const angle = z.number().finite().min(-1e6).max(1e6);
const unit = z.number().finite().min(-1).max(1);
const reach = z.object({ tip: z.object({ x: coord, y: coord, z: coord }), dir: z.object({ x: unit, y: unit, z: unit }), blend: z.number().finite().min(0).max(1) });
const robotMotion = z.object({ rootX: coord.optional(), gaitPhase: angle.optional(), legAmp: z.number().finite().min(0).max(1).optional(), armAmp: z.number().finite().min(0).max(1).optional(), reach: reach.optional() });
const poseInput = z.object({ anchor: z.enum(['tip', 'wrist']), point: vec3, curls });

export const SessionSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  createdAt: z.string(),
  scenarioId: z.string(),
  mode: z.enum(['coarse', 'medium', 'fine', 'adaptive']),
  frames: z.array(poseInput).min(1).max(7201),
  /** Robot root / gait per frame (same length as `frames`); absent in sessions saved before the robot could walk. */
  robot: z.array(robotMotion).max(7201).optional(),
});
export type Session = z.infer<typeof SessionSchema>;

const PREFIX = 'spaxel.session.';

export function sessionFromEngine(e: SpaxelEngine): Session {
  const frames: HumanPoseInput[] = e.store.range(0, e.store.length - 1).map((r) => r.human);
  const createdAt = new Date().toISOString();
  return {
    version: 1,
    id: `${Date.now().toString(36)}`,
    name: `${e.scenario.name} · ${createdAt.slice(0, 16).replace('T', ' ')}`,
    createdAt,
    scenarioId: e.scenario.id,
    mode: e.mode,
    robot: e.store.range(0, e.store.length - 1).map((r) => ({ rootX: r.robot.rootX, gaitPhase: r.robot.gaitPhase, legAmp: r.robot.legAmp, armAmp: r.robot.armAmp, reach: r.robot.reach })),
    frames: frames.map((f) => ({ anchor: f.anchor, point: f.point, curls: f.curls.map((c) => [...c]) as Session['frames'][number]['curls'] })),
  };
}

export async function saveSession(s: Session): Promise<void> {
  await set(PREFIX + s.id, SessionSchema.parse(s));
}

export interface SessionSummary {
  readonly id: string;
  readonly name: string;
  readonly frames: number;
}

export async function listSessions(): Promise<SessionSummary[]> {
  const all = (await keys()).filter((k): k is string => typeof k === 'string' && k.startsWith(PREFIX));
  const out: SessionSummary[] = [];
  for (const k of all) {
    const parsed = SessionSchema.safeParse(await get(k));
    if (parsed.success) out.push({ id: parsed.data.id, name: parsed.data.name, frames: parsed.data.frames.length });
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

export async function loadSession(id: string): Promise<Session> {
  const parsed = SessionSchema.safeParse(await get(PREFIX + id));
  if (!parsed.success) throw new Error(`Saved session is invalid: ${parsed.error.issues[0]?.message ?? 'unknown error'}`);
  return parsed.data;
}

export async function deleteSession(id: string): Promise<void> {
  await del(PREFIX + id);
}
