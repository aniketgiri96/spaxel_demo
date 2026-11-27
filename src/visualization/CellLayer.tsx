import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { probe, useTools } from '../state/toolStore';
import { dockPatch } from '../tools/dock';
import { isCellShown } from '../tools/probe';
import { keyCenter, packKey, packKeyOrNull, parentKey, resolutionOf, unpackKey, worldToIndex } from '../grid/hierarchy';
import { addScaled } from '../geometry/vec';
import { PROXIMITY_ORDER } from '../temporal/proximity';
import { ENTITY_BIT } from '../occupancy/occupancyEngine';
import type { ActiveCell } from '../occupancy/occupancyEngine';
import type { Level } from '../spatial/types';
import { createCellMaterial } from './cellShader';
import { forEachShellCell } from '../occupancy/voxelizer';
import { selectedCellKey } from '../inspector/inspect';
import { fx } from './fx';
import { PALETTE, SURFACE_COLOR } from './palette';

export const CELL_LAYER = 2;
/** Human body cells away from the hand: a dimmer teal than the hand itself. Shared with the legend. */
export const BODY_CELL_COLOR = '#2C7F96';
const CAPACITY = 260000;

const SURFACE_CELL = Object.fromEntries(Object.entries(SURFACE_COLOR).map(([k, hex]) => [k, new THREE.Color(hex)])) as Record<keyof typeof SURFACE_COLOR, THREE.Color>;

const C = {
  robotSplat: new THREE.Color('#7E8997'),
  hand: new THREE.Color(PALETTE.cyan),
  handFine: new THREE.Color(PALETTE.fine),
  body: new THREE.Color(BODY_CELL_COLOR),
  robot: new THREE.Color(PALETTE.blue),
  robotDim: new THREE.Color('#5F6772'),
  selected: new THREE.Color('#FFFFFF'),
  entered: new THREE.Color(PALETTE.highlighter),
  exited: new THREE.Color('#8A8A8A'),
  free: new THREE.Color(PALETTE.free),
  amber: new THREE.Color(PALETTE.amber),
  contact: new THREE.Color(PALETTE.contact),
};

/** Radius of the cursor highlight as a fraction of the camera's distance to the probed point. */
const PROBE_GLOW_FACTOR = 0.045;
const ENTER_FLASH_FRAMES = 14;
const EXIT_FADE_FRAMES = 24;

/** Maps instance id → cell key for picking. */
let instanceKeys = new Float64Array(CAPACITY);

/** All spaxel visualization: occupied, selected, entered, exited and local free cells in one InstancedMesh. */
export function CellLayer() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(createCellMaterial, []);
  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aFill', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1).setUsage(THREE.DynamicDrawUsage));
    return g;
  }, []);
  const stamp = useRef('');

  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useEffect(() => {
    mesh.current?.layers.set(CELL_LAYER);
    if (mesh.current) mesh.current.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }, []);

  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m) return;
    const ui = useUi.getState();
    // Cursor highlight: cells near the probed point are tinted in the shader (no instance rebuild).
    const p = probe.inside && ui.phase === 'main' ? probe.point : null;
    if (p) material.uniforms.uProbe.value.set(p.x, p.y, p.z);
    material.uniforms.uSplat.value = ui.viewMode === 'splats' && !ui.comparison ? 1 : 0;
    material.uniforms.uProbeRadius.value = p ? camera.position.distanceTo(material.uniforms.uProbe.value) * PROBE_GLOW_FACTOR : 0;
    const key = `${engine.viewRevision}|${engine.version}|${fx.revision}|${ui.viewMode}|${ui.showInterior}|${ui.showRobotCells}|${ui.showBodyCells}|${ui.showFreeCells}|${ui.airFilter}|${ui.comparison}|${engine.store.length}|${useTools.getState().isolateLevel}`;
    if (key === stamp.current) return;
    stamp.current = key;
    rebuild(m, geometry);
  });

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    // The measure tool owns clicks while it is active (see MeasureLayer).
    if (e.instanceId === undefined || useTools.getState().tool === 'measure') return;
    const k = instanceKeys[e.instanceId];
    if (!k && k !== 0) return;
    e.stopPropagation();
    engine.setSelection({ kind: 'spaxel', key: k });
    useUi.getState().set(dockPatch('inspector'));
  };

  return (
    <instancedMesh
      ref={mesh}
      renderOrder={5}
      args={[geometry, material, CAPACITY]}
      frustumCulled={false}
      raycast={raycastCells}
      onClick={onClick}
    />
  );
}

const tmpColor = new THREE.Color();

function rebuild(m: THREE.InstancedMesh, g: THREE.BufferGeometry): void {
  const ui = useUi.getState();
  const view = engine.view;
  const rec = view.record;
  const colors = (g.getAttribute('aColor') as THREE.InstancedBufferAttribute);
  const alphas = (g.getAttribute('aAlpha') as THREE.InstancedBufferAttribute);
  const mat = m.instanceMatrix.array as Float32Array;
  const col = colors.array as Float32Array;
  const alp = alphas.array as Float32Array;
  let n = 0;
  const fills = (g.getAttribute('aFill') as THREE.InstancedBufferAttribute);
  const fil = fills.array as Float32Array;
  if (ui.viewMode === 'geometry' && !ui.comparison) {
    m.count = 0;
    return;
  }
  // Spaxels view: solid lit cubes. Hybrid view: outlines over the opaque geometry.
  const splat = ui.viewMode === 'splats' && !ui.comparison;
  const solid = ui.viewMode === 'spaxels' || splat || ui.comparison;

  const selectedKey = selectedCellKey(engine);
  const recent = engine.recentTransitions(Math.max(ENTER_FLASH_FRAMES, EXIT_FADE_FRAMES));
  const enteredAge = new Map<number, number>();
  for (const e of recent.entered) if (e.age < ENTER_FLASH_FRAMES) enteredAge.set(e.key, Math.min(enteredAge.get(e.key) ?? 99, e.age));
  const stateRank = PROXIMITY_ORDER.indexOf(rec.state);
  const warn = stateRank >= PROXIMITY_ORDER.indexOf('interaction');
  const warnColor = rec.state === 'contact' ? C.contact : stateRank >= PROXIMITY_ORDER.indexOf('near') ? C.amber : C.amber;
  const hp = rec.proximity.humanPoint, rp = rec.proximity.robotPoint;
  const reveal = fx.cellReveal < 1 && fx.revealOrigin ? { o: fx.revealOrigin, r: fx.cellReveal * fx.revealRadius } : null;

  const push = (k: number, level: Level, color: THREE.Color, alpha: number, fill: number) => {
    if (n >= CAPACITY) return;
    const c = keyCenter(k);
    if (reveal) {
      const d = Math.hypot(c.x - reveal.o.x, c.y - reveal.o.y, c.z - reveal.o.z);
      if (d > reveal.r) return;
    }
    // Splat view: each cell is drawn as a sphere 1.7 cells wide, so neighbours overlap into a continuous surface.
    const s = resolutionOf(level) * (splat ? 1.7 : 0.996);
    const o = n * 16;
    mat[o] = s; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
    mat[o + 4] = 0; mat[o + 5] = s; mat[o + 6] = 0; mat[o + 7] = 0;
    mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = s; mat[o + 11] = 0;
    mat[o + 12] = c.x; mat[o + 13] = c.y; mat[o + 14] = c.z; mat[o + 15] = 1;
    col[n * 3] = color.r; col[n * 3 + 1] = color.g; col[n * 3 + 2] = color.b;
    alp[n] = alpha;
    fil[n] = fill;
    instanceKeys[n] = k;
    n++;
  };

  const filter = { showInterior: ui.showInterior, showRobotCells: ui.showRobotCells, showBodyCells: ui.showBodyCells, airFilter: ui.airFilter, isolateLevel: useTools.getState().isolateLevel, solid };
  for (const cell of view.cells.values()) {
    // One visibility rule for drawing and for the probe, so the needle never lands on a hidden cell.
    if (!isCellShown(cell, view.cells, view.parts, filter)) continue;
    // Hybrid view: outline only cells that are mostly material (centre inside the surface). Cells that merely
    // touch the surface would otherwise draw their cube outline out in the air around the body.
    if (!solid && cell.sdf > 0 && cell.key !== selectedKey) continue;
    // While the robot is walking its 10 mm cells are drawn straight from its parts (below), replacing its coarse cells.
    if (view.robotPreview && cell.level <= 1 && !(cell.entityMask & ENTITY_BIT.human)) continue;
    const isRobot = !(cell.entityMask & ENTITY_BIT.human);
    pushCell(cell, isRobot, !isRobot && view.parts[cell.partIndex].group === 'body');
  }

  if (view.robotPreview && ui.showRobotCells) {
    const size = resolutionOf(1) * (splat ? 1.7 : 0.996);
    const w = resolutionOf(1);
    const color = splat ? C.robotSplat : C.robot;
    const alpha = solid ? 1 : 0.85;
    for (const part of view.parts) {
      if (part.entityId !== 'robot') continue;
      forEachShellCell(part.shape, 1, (i, j, k, sdf) => {
        if (n >= CAPACITY || (!solid && sdf > 0)) return;
        const o = n * 16;
        mat[o] = size; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
        mat[o + 4] = 0; mat[o + 5] = size; mat[o + 6] = 0; mat[o + 7] = 0;
        mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = size; mat[o + 11] = 0;
        mat[o + 12] = (i + 0.5) * w; mat[o + 13] = (j + 0.5) * w; mat[o + 14] = (k + 0.5) * w; mat[o + 15] = 1;
        col[n * 3] = color.r; col[n * 3 + 1] = color.g; col[n * 3 + 2] = color.b;
        alp[n] = alpha;
        fil[n] = solid ? 1 : 0;
        instanceKeys[n] = NaN; // display-only: pause to get inspectable cells
        n++;
      });
    }
  }

  function pushCell(cell: ActiveCell, isRobot: boolean, isBody: boolean) {
    const k = cell.key;
    const level = cell.level;
    // Context = coarse body / robot cells away from the interaction; focus = the hand and refined cells.
    const context = level === 0 && (isRobot || isBody);
    // Human cells take the colour of the surface they belong to (skin, shirt, trousers…), so the voxelized
    // person still reads as a person; robot cells stay blue.
    const surface = view.parts[cell.partIndex]?.surface;
    let color: THREE.Color = isRobot ? (splat ? C.robotSplat : context ? C.robotDim : C.robot) : surface ? SURFACE_CELL[surface] : isBody ? C.body : level >= 2 ? C.handFine : C.hand;
    let alpha = solid ? 1 : context ? 0.14 : 0.85;
    const fill = solid ? 1 : 0;
    if (warn) {
      const c = keyCenter(k);
      const near = resolutionOf(level) * 2.2 + 4;
      const dh = Math.hypot(c.x - hp.x, c.y - hp.y, c.z - hp.z);
      const dr = Math.hypot(c.x - rp.x, c.y - rp.y, c.z - rp.z);
      if (dh < near || dr < near) { color = warnColor; alpha = Math.max(alpha, 0.9); }
    }
    const age = enteredAge.get(k);
    if (age !== undefined) {
      const t = 1 - age / ENTER_FLASH_FRAMES;
      tmpColor.copy(color).lerp(C.entered, 0.8 * t);
      color = tmpColor.clone();
      alpha = Math.min(1, alpha + 0.45 * t);
    }
    if (k === selectedKey) { color = C.selected; alpha = 1; }
    push(k, level, color, alpha, k === selectedKey && !solid ? 0.3 : fill);
  }

  // Recently exited cells fade out where they no longer exist.
  for (const e of recent.exited) {
    if (e.age >= EXIT_FADE_FRAMES || view.cells.has(e.key)) continue;
    const u = unpackKey(e.key);
    // The walking robot's coarse cells are replaced by its 10 mm shell, so their fading ghosts are not drawn either.
    if (view.robotPreview && u.level === 0) continue;
    push(e.key, u.level, C.exited, 0.6 * (1 - e.age / EXIT_FADE_FRAMES), 0);
  }

  // Local free-space neighbourhood around the fingertip at its active level.
  if (ui.showFreeCells) {
    const refined = new Set<number>();
    for (const k of view.cells.keys()) {
      let p = parentKey(k);
      while (p !== null && !refined.has(p)) { refined.add(p); p = parentKey(p); }
    }
    const level = rec.fingertipLevel;
    const tip = addScaled(view.human.fingertip, view.human.fingertipDir, -0.02);
    const c0 = worldToIndex(tip, level);
    const R = level === 0 ? 1 : 2;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) {
      const k = packKeyOrNull(level, c0.i + a, c0.j + b, c0.k + c);
      if (k === null) continue;
      if (refined.has(k) || hasOccupiedAncestorOrSelf(k, level)) continue;
      push(k, level, C.free, 0.3, 0);
    }
  }

  m.count = n;
  // InstancedMesh caches its raycast bounding sphere; invalidate it whenever instances change.
  m.boundingSphere = null;
  m.instanceMatrix.needsUpdate = true;
  colors.needsUpdate = true;
  alphas.needsUpdate = true;
  fills.needsUpdate = true;
}

function hasOccupiedAncestorOrSelf(k: number, level: Level): boolean {
  const cells = engine.view.cells;
  if (cells.has(k)) return true;
  const u = unpackKey(k);
  for (let l = level - 1; l >= 0; l--) {
    const f = 5 ** (level - l);
    if (cells.has(packKey(l as Level, Math.floor(u.i / f), Math.floor(u.j / f), Math.floor(u.k / f)))) return true;
  }
  return false;
}

export function resetInstanceKeys(): void {
  instanceKeys = new Float64Array(CAPACITY);
}

const rayBoxInv = new THREE.Vector3();

/**
 * Picking for the instanced cells: one ray / axis-aligned-box slab test per instance, reading the
 * instance buffer directly. (The stock InstancedMesh raycast tests 12 triangles per instance, which is
 * far too slow for 50k+ cells on every pointer move.)
 */
function raycastCells(this: THREE.InstancedMesh, raycaster: THREE.Raycaster, intersects: THREE.Intersection[]): void {
  const mat = this.instanceMatrix.array as Float32Array;
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  rayBoxInv.set(1 / d.x, 1 / d.y, 1 / d.z);
  let best = Infinity, bestId = -1;
  for (let n = 0; n < this.count; n++) {
    const b = n * 16;
    const h = mat[b] * 0.5;
    let t0 = (mat[b + 12] - h - o.x) * rayBoxInv.x, t1 = (mat[b + 12] + h - o.x) * rayBoxInv.x;
    let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
    t0 = (mat[b + 13] - h - o.y) * rayBoxInv.y; t1 = (mat[b + 13] + h - o.y) * rayBoxInv.y;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    if (tmax < tmin) continue;
    t0 = (mat[b + 14] - h - o.z) * rayBoxInv.z; t1 = (mat[b + 14] + h - o.z) * rayBoxInv.z;
    tmin = Math.max(tmin, Math.min(t0, t1)); tmax = Math.min(tmax, Math.max(t0, t1));
    if (tmax < tmin || tmax < 0) continue;
    const t = tmin > 0 ? tmin : tmax;
    if (t < best && t >= raycaster.near && t <= raycaster.far) { best = t; bestId = n; }
  }
  if (bestId >= 0) intersects.push({ distance: best, point: o.clone().addScaledVector(d, best), object: this, instanceId: bestId });
}
