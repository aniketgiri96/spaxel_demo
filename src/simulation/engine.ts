import type { Level, ProximityState, SpatialEvent, Vec3 } from '../spatial/types';
import { FRAME_SEC, NS_PER_SEC, frameToNs, nsToFrame } from '../spatial/units';
import { INITIAL_LATCH, baseLevelFor, buildRegions, stepLatch, stepZoomLevel } from '../grid/adaptive';
import type { AdaptiveLatch, FocusSphere, RefineRegion, ResolutionMode } from '../grid/adaptive';
import { unpackKey } from '../grid/hierarchy';
import { OccupancyEngine, findActiveCellAt } from '../occupancy/occupancyEngine';
import type { ActiveCell, OccupancySnapshot } from '../occupancy/occupancyEngine';
import { addScaled, distance, lerp, scale, sub, v3 } from '../geometry/vec';
import { boundingSphere } from '../geometry/primitives';
import type { Part } from '../geometry/primitives';
import { buildHumanPose } from './human';
import type { HumanPose, HumanPoseInput } from './human';
import { DIGIT_RADIUS_MM, ROBOT_DIGIT_ID, buildRobotPose, canHoldReach } from './robot';
import type { RobotPose, RobotPoseInput, RobotReach } from './robot';
import { FOLLOW_TARGET, createRecordedScenario, createScenario, followReach, smoothToward, stepFollow } from './scenarios';
import type { FollowState, RobotMotion, Scenario, ScenarioId } from './scenarios';
import { KEEP_OUT_CELLS, LOOKAHEAD_CELLS, coarseCells, dilate, lookAhead, robotBodyCells, stepRobot } from './sharedSpace';
import { ENV_CELL_MM } from '../occupancy/environment';
import type { RobotPlan } from './sharedSpace';
import { computeProximity, rawProximityState, stepProximityState, transitionEvents } from '../temporal/proximity';
import type { ProximityResult } from '../temporal/proximity';
import { TemporalStore } from '../temporal/temporalStore';
import type { FrameRecord } from '../temporal/temporalStore';

export type Selection =
  | { readonly kind: 'fingertip' }
  | { readonly kind: 'entity'; readonly entityId: 'human' | 'robot' }
  | { readonly kind: 'group'; readonly group: string }
  | { readonly kind: 'part'; readonly partId: string }
  | { readonly kind: 'spaxel'; readonly key: number };

export interface FrameView {
  readonly frameId: number;
  readonly record: FrameRecord;
  readonly human: HumanPose;
  readonly robot: RobotPose;
  readonly parts: readonly Part[];
  readonly cells: ReadonlyMap<number, ActiveCell>;
  readonly regions: readonly RefineRegion[];
  /** True when cells were re-voxelized for the current resolution settings rather than read from history. */
  readonly recomputed: boolean;
  /**
   * True while playing a frame in which the robot moved: the cell map holds the robot at 50 mm (what is recorded
   * and planned on) and the display resolves its 10 mm surface cells directly from the parts each frame.
   */
  readonly robotPreview: boolean;
  readonly counts: readonly number[];
}

const MOVEMENT_SPEED_MM_S = 5;
/** The tracked fingertip cell is sampled just beneath the surface tip, so it is the finest boundary cell. */
export const TIP_PROBE_MM = 0.02;
const RETRACTION_MARGIN_MM = 3;
const MAX_STEPS_PER_UPDATE = 10;
const AUTO_REPLAY_DELAY_S = 1.2;

const isTrackedFinger = (p: Part): boolean => p.group === 'finger:index';
const isRobotDigit = (p: Part): boolean => p.id === ROBOT_DIGIT_ID;

/** Bounding spheres of the chosen parts: what a 2 mm region has to cover to resolve them completely. */
function partSpheres(parts: readonly Part[], pick: (p: Part) => boolean): FocusSphere[] {
  return parts.filter(pick).map((p) => boundingSphere(p.shape));
}

/** Tip of the robot's digit while its arm is meaningfully raised (drives 2 mm refinement on the robot's side). */
function reachTip(robot: RobotPoseInput): Vec3 | null {
  return robot.reach && robot.reach.blend > 0.3 ? robot.reach.tip : null;
}

/**
 * The cell tracked as "the fingertip cell": the finest active cell at the tip. If the tip only grazes
 * a cell (less material than the occupancy threshold), the next cell inward along the finger is used.
 */
export function fingertipCell(cells: ReadonlyMap<number, ActiveCell>, human: HumanPose): ActiveCell | null {
  const snap = { cells } as OccupancySnapshot;
  for (const depth of [TIP_PROBE_MM, 0.5, 2, 5]) {
    const c = findActiveCellAt(snap, addScaled(human.fingertip, human.fingertipDir, -depth));
    if (c) return c;
  }
  return null;
}

/** React-free simulation + recording engine. UI reads `view` every animation frame; discrete changes notify subscribers. */
export class SpaxelEngine {
  scenario: Scenario;
  store = new TemporalStore();
  mode: ResolutionMode = 'adaptive';
  playing = false;
  speed = 1;
  timeNs = 0;
  replaying = false;
  completed = false;
  selection: Selection = { kind: 'fingertip' };
  /** The fingertip is the default selection, so it starts resolved at 2 mm. */
  fingertipFocus = true;
  view!: FrameView;

  /** Live simulation occupancy (incremental across consecutive frames). */
  private readonly occ = new OccupancyEngine();
  /** Separate incremental occupancy for re-voxelizing historical poses, so the live cell map is never disturbed. */
  private readonly viewOcc = new OccupancyEngine();
  private readonly listeners = new Set<() => void>();
  private liveCells: ReadonlyMap<number, ActiveCell> | null = null;
  private zoom: { center: Vec3; level: Level } | null = null;
  private zoomLevel: Level = 0;
  private manualTarget: Vec3 | null = null;
  private manualTip: Vec3 | null = null;
  private manualCurls: HumanPoseInput['curls'] | null = null;
  private replayCountdown: number | null = null;
  /** Robot pose carried into a manual session started from another scenario. */
  private heldRobot: RobotPoseInput | null = null;
  /** Manual control started from the follow scenario: the robot's digit keeps following the fingertip. */
  private manualFollow: FollowState | null = null;
  private flags = { moved: false, retractArmed: false, minD: Infinity, eventSeq: 0 };
  version = 0;
  /** Increments whenever the displayed view (frame or re-voxelized cells) changes. */
  viewRevision = 0;

  constructor(initial: ScenarioId = 'approach') {
    this.scenario = createScenario(initial);
    this.resetRecording();
  }

  // ---------- subscriptions ----------
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ---------- scenario control ----------
  loadScenario(id: ScenarioId, autoplay = false): void {
    const prevInput = this.view?.record.human;
    this.heldRobot = id === 'manual' ? this.view?.record.robot ?? null : null;
    this.manualFollow = id === 'manual' ? this.heldFollowState() : null;
    this.scenario = createScenario(id);
    if (id === 'manual' && prevInput) {
      this.manualTip = this.view.human.fingertip;
      this.manualTarget = this.manualTip;
      this.manualCurls = prevInput.curls;
    }
    this.resetRecording();
    this.playing = autoplay;
    this.notify();
  }

  /** Loads a saved session: recorded pose inputs are re-run through the deterministic spatial pipeline. */
  loadRecorded(name: string, inputs: readonly HumanPoseInput[], mode: ResolutionMode, robots?: readonly RobotMotion[]): void {
    this.scenario = createRecordedScenario(name, inputs, robots);
    this.mode = mode;
    this.resetRecording();
    this.seek(this.lastFrame);
    this.seek(0);
    this.playing = false;
    this.notify();
  }

  /** Follow state to carry into manual control, or null when the robot was not following the hand. */
  private heldFollowState(): FollowState | null {
    if (this.scenario.id === 'manual') return this.manualFollow;
    const reach = this.view?.record.robot.reach;
    if (this.scenario.id !== 'follow' || !reach) return null;
    return { blend: reach.blend, gapMm: distance(reach.tip, this.view.human.fingertip) - DIGIT_RADIUS_MM };
  }

  /** This frame's follow state under manual control: continues from the last recorded frame. */
  private nextFollowState(): FollowState | null {
    if (!this.manualFollow) return null;
    const prev = this.store.last();
    if (!prev?.robot.reach) return this.manualFollow;
    return stepFollow({ blend: prev.robot.reach.blend, gapMm: distance(prev.robot.reach.tip, prev.fingertip) - DIGIT_RADIUS_MM }, FRAME_SEC);
  }

  private manualReach(human: HumanPose): RobotReach | undefined {
    const state = this.nextFollowState();
    return state ? followReach(human, state) : undefined;
  }

  private resetRecording(): void {
    this.store = new TemporalStore();
    this.liveCells = null;
    this.timeNs = 0;
    this.replaying = false;
    this.completed = false;
    this.replayCountdown = null;
    this.flags = { moved: false, retractArmed: false, minD: Infinity, eventSeq: 0 };
    this.simulateNext();
    this.setFrame(0);
  }

  get lastFrame(): number {
    return nsToFrame(this.scenario.durationNs);
  }

  get currentFrame(): number {
    return this.view.frameId;
  }

  play(): void {
    if (this.completed || this.timeNs >= this.scenario.durationNs) {
      this.replay();
      return;
    }
    this.playing = true;
    this.replayCountdown = null;
    this.setFrame(this.view.frameId);
    this.notify();
  }

  pause(): void {
    this.playing = false;
    this.replayCountdown = null;
    this.refreshView();
    this.notify();
  }

  restart(): void {
    this.loadScenario(this.scenario.id, true);
  }

  /** Plays back the recorded history from frame 0 (reconstruction, not re-simulation). */
  replay(): void {
    this.replaying = true;
    this.timeNs = 0;
    this.playing = true;
    this.replayCountdown = null;
    this.setFrame(0);
    this.notify();
  }

  setSpeed(s: number): void {
    this.speed = s;
    this.notify();
  }

  /** Jumps to a frame; frames not yet recorded are simulated deterministically first. */
  seek(frame: number): void {
    const maxFrame = this.scenario.poseAt ? this.lastFrame : this.store.length - 1;
    const f = Math.max(0, Math.min(Math.round(frame), maxFrame));
    while (this.store.length <= f) this.simulateNext();
    this.timeNs = frameToNs(f);
    if (f < this.store.length - 1) this.replaying = true;
    this.replayCountdown = null;
    this.setFrame(f);
    this.notify();
  }

  setMode(mode: ResolutionMode): void {
    this.mode = mode;
    // Nothing recorded yet beyond frame 0: re-record so history reflects the chosen resolution.
    if (this.store.length === 1 && !this.playing) this.resetRecording();
    else this.refreshView();
    this.notify();
  }

  setSelection(sel: Selection): void {
    this.selection = sel;
    this.fingertipFocus = sel.kind === 'fingertip' || (sel.kind === 'group' && sel.group === 'finger:index');
    this.refreshView();
    this.notify();
  }

  /**
   * Point the viewer is zooming into (the surface under the cursor, or the orbit target) and the camera's
   * distance to it. Cells refine around this point as the camera gets closer.
   */
  setCameraFocus(center: Vec3, cameraDistanceMm: number): void {
    const lvl = stepZoomLevel(this.zoomLevel, cameraDistanceMm);
    // Quantise the focus to a fraction of the zoom region so tiny camera jitter does not re-voxelize.
    const step = lvl >= 5 ? 0.08 : lvl === 4 ? 0.4 : lvl === 3 ? 2 : 10;
    const q = (n: number) => Math.round(n / step) * step;
    const next = lvl === 0 ? null : { center: v3(q(center.x), q(center.y), q(center.z)), level: lvl };
    const changed = lvl !== this.zoomLevel || JSON.stringify(next) !== JSON.stringify(this.zoom);
    this.zoomLevel = lvl;
    this.zoom = next;
    if (changed && !this.playing) this.refreshView();
  }

  // ---------- manual control ----------
  /** Moves the fingertip toward a world target; starts a recorded manual session if needed. */
  setManualTarget(target: Vec3): void {
    if (this.scenario.id !== 'manual') this.loadScenario('manual');
    if (this.completed) this.loadScenario('manual');
    if (this.view.frameId < this.store.length - 1) {
      // Resume from the live head so the drag drives new frames instead of replaying history.
      this.replaying = false;
      this.timeNs = frameToNs(this.store.length - 1);
      this.setFrame(this.store.length - 1);
    }
    this.manualTarget = target;
    if (!this.playing) {
      this.playing = true;
      this.notify();
    }
  }

  get fingertipTarget(): Vec3 | null {
    return this.manualTarget;
  }

  // ---------- main loop ----------
  update(dtSec: number): void {
    if (this.replayCountdown !== null) {
      this.replayCountdown -= dtSec;
      if (this.replayCountdown <= 0) this.replay();
      return;
    }
    if (!this.playing) return;
    const dur = this.scenario.durationNs;
    this.timeNs = Math.min(dur, this.timeNs + dtSec * this.speed * NS_PER_SEC);
    let target = Math.min(nsToFrame(this.timeNs), this.lastFrame);
    const recordedEnd = this.store.length - 1;
    // Manual / saved sessions have no script beyond their recording: replay ends at the recorded head.
    if (this.replaying && !this.scenario.poseAt && target >= recordedEnd) {
      this.setFrame(recordedEnd);
      this.timeNs = frameToNs(recordedEnd);
      this.finish();
      return;
    }
    // Reaching the live head while playing resumes live recording.
    if (target > recordedEnd) this.replaying = false;
    let steps = 0;
    while (this.store.length <= target && steps < MAX_STEPS_PER_UPDATE) {
      this.simulateNext();
      steps++;
    }
    if (this.store.length <= target) {
      target = this.store.length - 1;
      this.timeNs = frameToNs(target);
    }
    if (target !== this.view.frameId) this.setFrame(target);
    if (this.timeNs >= dur) this.finish();
  }

  private finish(): void {
    this.playing = false;
    this.refreshView();
    const wasReplay = this.replaying;
    this.completed = true;
    if (this.scenario.autoReplay && !wasReplay) this.replayCountdown = AUTO_REPLAY_DELAY_S;
    this.notify();
  }

  // ---------- simulation step ----------
  /** When true, a moving robot is still resolved at the full base level every frame (slower, finer). */
  fineWhileMoving = false;
  /** Scanned-room cells (50 mm) the robot must not walk into; set once when the room has loaded. */
  environment: ReadonlySet<number> | null = null;
  private liveParts: readonly Part[] = [];
  private keepOutCache: { sig: string; set: Set<number> } | null = null;

  /** Keep-out zone for a frame's cells: the person's 50 mm cells grown by the safety margin (cached per hand pose). */
  keepOutFor(cells: ReadonlyMap<number, ActiveCell>, sig: string): Set<number> {
    if (this.keepOutCache?.sig === sig) return this.keepOutCache.set;
    const set = dilate(coarseCells(cells, 'human'), KEEP_OUT_CELLS);
    this.keepOutCache = { sig, set };
    return set;
  }

  /** Reactive robot: plans this frame's motion from the previous frame's cells. */
  private planRobot(prev: FrameRecord | null): { motion: RobotMotion; plan: RobotPlan } {
    const start = this.scenario.robotStart ?? {};
    if (!prev || !this.liveCells) return { motion: start, plan: { freeMm: LOOKAHEAD_CELLS * ENV_CELL_MM, speed: 0, state: 'advancing', blockedBy: null } };
    const sig = `${prev.fingertip.x.toFixed(2)},${prev.fingertip.y.toFixed(2)},${prev.fingertip.z.toFixed(2)}`;
    const parts = this.liveParts;
    const look = lookAhead(robotBodyCells(parts), this.keepOutFor(this.liveCells, sig), this.environment);
    return stepRobot({ motion: prev.robot, plan: prev.plan ?? null }, look);
  }

  /** Robot root / gait for a frame: scripted by the scenario, otherwise the robot stays where it last was. */
  private robotMotionAt(tNs: number): RobotMotion {
    if (this.scenario.robotAt) return this.scenario.robotAt(tNs);
    const prev = this.store.last()?.robot ?? this.heldRobot;
    return prev ? { rootX: prev.rootX, gaitPhase: prev.gaitPhase, legAmp: 0, armAmp: 0 } : {};
  }

  private nextHumanInput(f: number): HumanPoseInput {
    if (this.scenario.poseAt) return this.scenario.poseAt(frameToNs(f));
    const prev = this.store.last();
    const curls = this.manualCurls ?? prev?.human.curls ?? createScenario('approach').poseAt!(0).curls;
    const tip0 = this.manualTip ?? prev?.fingertip ?? createScenario('approach').poseAt!(0).point;
    const goal = this.manualTarget ?? tip0;
    let tip = f === 0 ? tip0 : smoothToward(tip0, goal, FRAME_SEC);
    tip = this.constrainManualTip(tip0, tip, curls);
    this.manualTip = tip;
    return { anchor: 'tip', point: tip, curls };
  }

  /** Keeps the manual fingertip reachable and stops it at the robot surface (contact candidate, no penetration). */
  private constrainManualTip(from: Vec3, to: Vec3, curls: HumanPoseInput['curls']): Vec3 {
    const follow = this.nextFollowState();
    const test = (p: Vec3) => {
      const h = buildHumanPose({ anchor: 'tip', point: p, curls });
      if (!h.reachable) return { ok: false, d: 0 };
      const motion = this.robotMotionAt(0);
      // Following: the hand may only go where the robot's arm can still hold the gap without folding into its own body.
      if (follow && !canHoldReach({ lookAt: p, ...motion, reach: followReach(h, FOLLOW_TARGET) })) return { ok: false, d: 0 };
      const reach = follow ? followReach(h, follow) : undefined;
      const d = computeProximity(h.parts, buildRobotPose({ lookAt: p, ...motion, reach }).parts).distanceMm;
      return { ok: d > 0, d };
    };
    if (distance(from, to) < 1e-6) return to;
    if (test(to).ok) return to;
    let lo = 0, hi = 1;
    for (let it = 0; it < 24; it++) {
      const mid = (lo + hi) / 2;
      if (test(lerp(from, to, mid)).ok) lo = mid;
      else hi = mid;
    }
    return lerp(from, to, lo);
  }

  private computeOccupancy(occ: OccupancyEngine, human: HumanPose, robot: RobotPose, prox: ProximityResult, latch: AdaptiveLatch, mode: ResolutionMode, robotCoarse: boolean, robotTip: Vec3 | null): { snap: OccupancySnapshot; regions: RefineRegion[] } {
    const regions = buildRegions(mode, latch, {
      fingertip: human.fingertip,
      fingerSpheres: partSpheres(human.parts, isTrackedFinger),
      robotPoint: prox.robotPoint,
      fingertipSelected: this.fingertipFocus,
      robotTip,
      robotSpheres: robotTip ? partSpheres(robot.parts, isRobotDigit) : undefined,
      zoom: this.zoom,
    });
    const parts = [...human.parts, ...robot.parts];
    const firstRobotPart = human.parts.length;
    return { snap: occ.compute(parts, regions, baseLevelFor(mode), robotCoarse ? (p) => p >= firstRobotPart : undefined), regions };
  }

  private simulateNext(): void {
    const f = this.store.length;
    const tNs = frameToNs(f);
    const prev = this.store.last();
    const input = this.nextHumanInput(f);
    const human = buildHumanPose(input);
    const planned = this.scenario.reactive ? this.planRobot(prev) : null;
    const reach = this.scenario.reachAt?.(tNs) ?? this.manualReach(human);
    const base = planned ? planned.motion : this.robotMotionAt(tNs);
    const motion = reach ? { ...base, reach } : base;
    const robotInput: RobotPoseInput = { lookAt: human.fingertip, ...motion };
    const robot = buildRobotPose(robotInput);
    const robotCoarse = !this.fineWhileMoving && prev !== null && (prev.robot.rootX !== robotInput.rootX || prev.robot.gaitPhase !== robotInput.gaitPhase);
    const prox = computeProximity(human.parts, robot.parts);
    const d = prox.distanceMm;
    const state: ProximityState = prev ? stepProximityState(prev.state, d) : rawProximityState(d);
    const latch = stepLatch(prev?.latch ?? INITIAL_LATCH, d);
    const { snap, regions } = this.computeOccupancy(this.occ, human, robot, prox, latch, this.mode, robotCoarse, reachTip(robotInput));
    const tipCell = fingertipCell(snap.cells, human);
    const velocity = prev ? scale(sub(human.fingertip, prev.fingertip), 1 / FRAME_SEC) : v3(0, 0, 0);
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const closingSpeed = prev ? Math.abs(d - prev.proximity.distanceMm) / FRAME_SEC : 0;
    const events = this.detectEvents(f, tNs, prev?.state ?? null, state, d, Math.max(speed, closingSpeed), tipCell?.key ?? null);
    const record: FrameRecord = {
      frameId: f, tNs, human: input, robot: robotInput, robotCoarse, fingertip: human.fingertip, velocity, speedMmPerSec: speed,
      proximity: prox, state, latch, mode: this.mode, regions,
      fingertipCellKey: tipCell?.key ?? null, fingertipLevel: tipCell?.level ?? 0,
      counts: snap.counts, events, plan: planned?.plan,
      // Frame 0 is the baseline (stored as a keyframe); later frames store what changed.
      diff: f === 0 ? { entered: [], updated: [], exited: new Float64Array(0) } : { entered: snap.diff.entered, updated: snap.diff.updated, exited: Float64Array.from(snap.diff.exited) },
    };
    this.store.append(record, snap.cells);
    this.liveCells = snap.cells;
    this.liveParts = snap.parts;
  }

  private detectEvents(f: number, tNs: number, prevState: ProximityState | null, state: ProximityState, d: number, speed: number, tipKey: number | null): SpatialEvent[] {
    const idx = tipKey !== null ? (({ i, j, k }) => ({ i, j, k }))(unpackKey(tipKey)) : null;
    const mkEvent = (type: SpatialEvent['type']): SpatialEvent => ({
      eventId: `evt-${String(++this.flags.eventSeq).padStart(4, '0')}`, type, entityId: 'human.hand.r.index', timestampNs: tNs, frameId: f, distanceMm: d, spaxelIndex: idx,
    });
    const out: SpatialEvent[] = [];
    if (!this.flags.moved && speed > MOVEMENT_SPEED_MM_S) {
      this.flags.moved = true;
      out.push(mkEvent('MOVEMENT_START'));
    }
    const transitions = transitionEvents(prevState, state);
    for (const t of transitions) out.push(mkEvent(t));
    // Arm retraction detection when entering critical proximity; track the closest approach while armed.
    if (transitions.includes('CRITICAL_PROXIMITY') || transitions.includes('CONTACT_CANDIDATE')) this.flags.retractArmed = true;
    if (this.flags.retractArmed) this.flags.minD = Math.min(this.flags.minD, d);
    if (this.flags.retractArmed && d > this.flags.minD + RETRACTION_MARGIN_MM) {
      this.flags.retractArmed = false;
      this.flags.minD = Infinity;
      out.push(mkEvent('RETRACTION'));
    }
    return out;
  }

  // ---------- view reconstruction ----------
  private setFrame(f: number): void {
    const record = this.store.frame(f);
    const human = buildHumanPose(record.human);
    const robot = buildRobotPose(record.robot);
    const parts = [...human.parts, ...robot.parts];
    const isLiveEnd = f === this.store.length - 1 && this.liveCells !== null;
    const cells = isLiveEnd ? this.liveCells! : this.store.cellsAt(f);
    this.view = { frameId: f, record, human, robot, parts, cells, regions: record.regions, recomputed: false, robotPreview: record.robotCoarse && this.playing, counts: record.counts };
    this.viewRevision++;
    this.refreshView();
  }

  /** Re-voxelizes the current historical pose when resolution settings differ from what was recorded. */
  private refreshView(): void {
    if (!this.view) return;
    const { record, human, robot } = this.view;
    const regions = buildRegions(this.mode, record.latch, {
      fingertip: human.fingertip, fingerSpheres: partSpheres(human.parts, isTrackedFinger),
      robotPoint: record.proximity.robotPoint, fingertipSelected: this.fingertipFocus,
      robotTip: reachTip(record.robot), robotSpheres: reachTip(record.robot) ? partSpheres(robot.parts, isRobotDigit) : undefined, zoom: this.zoom,
    });
    // Paused on a frame where the robot was moving: resolve the whole robot at the base level so it can be inspected.
    const fineRobot = record.robotCoarse && !this.playing;
    const sameSettings = baseLevelFor(this.mode) === baseLevelFor(record.mode) && JSON.stringify(regions) === JSON.stringify(record.regions);
    if (!fineRobot && sameSettings) {
      if (this.view.recomputed) this.setFrame(this.view.frameId);
      return;
    }
    const { snap } = this.computeOccupancy(this.viewOcc, human, robot, record.proximity, record.latch, this.mode, record.robotCoarse && !fineRobot, reachTip(record.robot));
    // `recomputed` means the resolution settings differ from the recording; resolving a paused robot at 10 mm does not.
    this.view = { ...this.view, cells: snap.cells, regions, recomputed: !sameSettings, robotPreview: false, counts: snap.counts };
    this.viewRevision++;
  }

  /** Cells that entered / exited within the last `window` frames, with their age in frames. */
  recentTransitions(window = 24): { entered: { key: number; age: number }[]; exited: { key: number; age: number }[] } {
    const f = this.view.frameId;
    const entered: { key: number; age: number }[] = [];
    const exited: { key: number; age: number }[] = [];
    if (this.view.recomputed) return { entered, exited };
    for (const r of this.store.range(f - window + 1, f)) {
      if (r.frameId === 0) continue;
      const age = f - r.frameId;
      for (const c of r.diff.entered) entered.push({ key: c.key, age });
      for (let n = 0; n < r.diff.exited.length; n++) exited.push({ key: r.diff.exited[n], age });
    }
    return { entered, exited };
  }

  /** Fingertip positions over the recorded history up to the current frame (trajectory trail). */
  trail(maxPoints = 900): Vec3[] {
    const f = this.view.frameId;
    const from = Math.max(0, f - maxPoints);
    return this.store.range(from, f).map((r) => r.fingertip);
  }

  get isLive(): boolean {
    return !this.replaying && this.view.frameId === this.store.length - 1;
  }
}
