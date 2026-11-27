import { describe, expect, it } from 'vitest';
import { SpaxelEngine } from '../../src/simulation/engine';
import { OccupancyEngine } from '../../src/occupancy/occupancyEngine';
import { buildHumanPose } from '../../src/simulation/human';
import { buildRobotPose } from '../../src/simulation/robot';
import { frameToNs } from '../../src/spatial/units';
import { baseLevelFor } from '../../src/grid/adaptive';
import { KEYFRAME_INTERVAL } from '../../src/temporal/temporalStore';
import { stepProximityState, transitionEvents } from '../../src/temporal/proximity';

function runToEnd(engine: SpaxelEngine): void {
  engine.seek(engine.lastFrame);
}

describe('proximity state machine', () => {
  it('emits one event per band crossed and SEPARATED when leaving', () => {
    expect(transitionEvents('separated', 'interaction')).toEqual(['APPROACHING', 'INTERACTION_REGION']);
    expect(transitionEvents('near', 'separated')).toEqual(['SEPARATED']);
    expect(transitionEvents(null, 'separated')).toEqual(['SEPARATED']);
  });
  it('applies hysteresis when moving away', () => {
    expect(stepProximityState('near', 21)).toBe('near');
    expect(stepProximityState('near', 22)).toBe('interaction');
    expect(stepProximityState('separated', 99.9)).toBe('approaching');
  });
});

describe('SpaxelEngine — approach scenario', () => {
  const engine = new SpaxelEngine('approach');
  runToEnd(engine);
  const events = engine.store.events;
  const frameOf = (type: string) => events.find((e) => e.type === type)?.frameId;

  it('records every frame of the 13 s scenario', () => {
    expect(engine.store.length).toBe(781);
    expect(engine.store.frame(180).tNs).toBe(3_000_000_000);
  });

  it('fires proximity events once, on their exact frames', () => {
    expect(frameOf('SEPARATED')).toBe(0);
    expect(frameOf('APPROACHING')).toBe(180);
    expect(frameOf('INTERACTION_REGION')).toBe(276);
    expect(frameOf('NEAR_ROBOT')).toBe(360);
    expect(frameOf('CRITICAL_PROXIMITY')).toBe(420);
    expect(frameOf('CONTACT_CANDIDATE')).toBe(492);
    for (const t of ['APPROACHING', 'INTERACTION_REGION', 'NEAR_ROBOT', 'CRITICAL_PROXIMITY', 'CONTACT_CANDIDATE']) {
      expect(events.filter((e) => e.type === t)).toHaveLength(1);
    }
  });

  it('detects movement start and retraction', () => {
    expect(frameOf('MOVEMENT_START')).toBeGreaterThan(20);
    expect(frameOf('MOVEMENT_START')).toBeLessThan(40);
    expect(frameOf('RETRACTION')).toBeGreaterThan(564);
    expect(events.filter((e) => e.type === 'RETRACTION')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'MOVEMENT_START')).toHaveLength(1);
  });

  it('distance is exact at threshold frames', () => {
    expect(engine.store.frame(360).proximity.distanceMm).toBeCloseTo(20, 2);
    expect(engine.store.frame(492).proximity.distanceMm).toBeLessThan(0.01);
    expect(engine.store.frame(492).proximity.humanPartId).toBe('human.hand.r.index.distal');
    expect(engine.store.frame(492).proximity.robotPartId).toBe('robot.chest');
  });

  it('keeps both whole bodies at 10 mm, the fingertip at 2 mm, and refines the robot side as it closes in', () => {
    // far apart: only the tracked fingertip is at 2 mm
    expect([...new Set(engine.store.frame(0).regions.map((r) => r.reason))]).toEqual(['Fingertip selected']);
    expect(engine.store.frame(0).counts[1]).toBeGreaterThan(0);
    expect(engine.store.frame(420).counts[2]).toBeGreaterThan(engine.store.frame(0).counts[2]);
    expect(engine.store.frame(360).counts[1]).toBeGreaterThan(0);
    expect(engine.store.frame(420).counts[2]).toBeGreaterThan(0);
    expect(engine.store.frame(420).fingertipLevel).toBe(2);
  });

  it('reconstructs occupancy at any frame identical to a fresh computation', () => {
    const occ = new OccupancyEngine();
    for (const f of [0, 1, KEYFRAME_INTERVAL - 1, 333, 492, 700]) {
      const rec = engine.store.frame(f);
      const human = buildHumanPose(rec.human);
      const robot = buildRobotPose(rec.robot);
      const fresh = occ.compute([...human.parts, ...robot.parts], rec.regions, baseLevelFor(rec.mode), rec.robotCoarse ? (p) => p >= human.parts.length : undefined);
      const stored = engine.store.cellsAt(f);
      expect(stored.size).toBe(fresh.cells.size);
      for (const [k, c] of fresh.cells) expect(stored.get(k)?.partIndex).toBe(c.partIndex);
    }
  });

  it('seeking backwards reconstructs historical pose and distance (replay is not re-simulation)', () => {
    engine.seek(360);
    expect(engine.view.record.proximity.distanceMm).toBeCloseTo(20, 2);
    expect(engine.view.human.fingertip).toEqual(engine.store.frame(360).fingertip);
    expect(engine.replaying).toBe(true);
    expect(engine.store.length).toBe(781);
  });

  it('changing resolution while paused re-voxelizes the historical pose', () => {
    engine.seek(10); // a frame where the robot is standing still
    const before = engine.view.cells.size;
    engine.setMode('fine');
    expect(engine.view.recomputed).toBe(true);
    expect(engine.view.cells.size).toBeGreaterThan(before);
    engine.setMode('adaptive');
    expect(engine.view.recomputed).toBe(false);
  });

  it('is deterministic across runs', () => {
    const other = new SpaxelEngine('approach');
    other.seek(500);
    for (const f of [100, 300, 500]) {
      expect(other.store.frame(f).fingertip).toEqual(engine.store.frame(f).fingertip);
      expect(other.store.frame(f).counts).toEqual(engine.store.frame(f).counts);
    }
  });
});

describe('SpaxelEngine — playback loop and manual control', () => {
  it('advances by simulation time and auto-replays the approach after completion', () => {
    const e = new SpaxelEngine('approach');
    e.play();
    for (let n = 0; n < 60; n++) e.update(1 / 60);
    expect(e.currentFrame).toBe(60);
    expect(e.timeNs).toBeCloseTo(frameToNs(60), -3);
    e.setSpeed(4);
    for (let n = 0; n < 400 && e.playing; n++) e.update(1 / 60);
    expect(e.completed).toBe(true);
    for (let n = 0; n < 80; n++) e.update(1 / 60);
    expect(e.replaying).toBe(true);
    expect(e.playing).toBe(true);
  });

  it('manual target moves the fingertip and stops at the robot surface', () => {
    const e = new SpaxelEngine('trajectory');
    const start = e.view.human.fingertip;
    e.setManualTarget({ x: start.x + 30, y: start.y + 10, z: start.z });
    for (let n = 0; n < 60; n++) e.update(1 / 60);
    expect(e.scenario.id).toBe('manual');
    expect(e.view.human.fingertip.x).toBeGreaterThan(start.x + 25);
    e.setManualTarget({ x: 600, y: 1405, z: 110 });
    for (let n = 0; n < 240; n++) e.update(1 / 60);
    expect(e.view.record.proximity.distanceMm).toBeGreaterThanOrEqual(0);
    expect(e.view.record.proximity.distanceMm).toBeLessThan(2);
  });

  it('runs every scripted scenario to completion', () => {
    for (const id of ['static', 'finger', 'trajectory'] as const) {
      const e = new SpaxelEngine(id);
      e.seek(e.lastFrame);
      expect(e.store.length).toBe(e.lastFrame + 1);
      expect(e.store.events.length).toBeGreaterThan(0);
    }
  });
});
