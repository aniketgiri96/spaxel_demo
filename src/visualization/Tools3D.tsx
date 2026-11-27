import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { clearProbe, highlight, probe, setProbe, useTools, viewScale } from '../state/toolStore';
import type { Anchor } from '../state/toolStore';
import type { Vec3 } from '../spatial/types';
import { keyCenter, resolutionOf, unpackKey } from '../grid/hierarchy';
import { findActiveCellAt } from '../occupancy/occupancyEngine';
import type { OccupancySnapshot } from '../occupancy/occupancyEngine';
import { raycastParts } from '../geometry/raycast';
import { TIP_PROBE_MM } from '../simulation/engine';
import { isCellShown, pickCell } from '../tools/probe';
import { closestParamOnAxis, formatDelta, formatLength, measureBetween } from '../tools/measure';
import { mmPerPixel } from '../tools/scaleBar';
import { getControls } from '../scene/cameraBus';
import { PALETTE } from './palette';
import { fx } from './fx';

const PROBE_COLOR = PALETTE.ink;
const MEASURE_COLOR = '#FF8AE2';
/** The probed cell's outline starts enlarged and settles onto the cell, so each new cell visibly "pops". */
const POP_START_SCALE = 1.45;
const POP_REST_SCALE = 1.02;
const POP_SETTLE_PER_SECOND = 14;
const HIGHLIGHT_COLOR = PALETTE.amber;
const MAX_RAY_MM = 12000;
const NEEDLE_LENGTH_FACTOR = 0.07;
const CLICK_SLOP_PX = 4;
const OVERLAY_ORDER = 14;
const tmpTarget = new THREE.Vector3();
const clickNdc = new THREE.Vector2();

const toArray = (p: Vec3): [number, number, number] => [p.x, p.y, p.z];

function makeLine(color: string, points = 2): THREE.Line {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
  line.renderOrder = OVERLAY_ORDER;
  line.frustumCulled = false;
  line.raycast = () => undefined;
  return line;
}

function makeDots(color: string, count: number, sizePx: number): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const dots = new THREE.Points(g, new THREE.PointsMaterial({ color, size: sizePx, sizeAttenuation: false, depthTest: false, transparent: true }));
  dots.renderOrder = OVERLAY_ORDER + 1;
  dots.frustumCulled = false;
  dots.raycast = () => undefined;
  return dots;
}

function setPoints(obj: THREE.Line | THREE.Points, points: readonly Vec3[]): void {
  const pos = obj.geometry.getAttribute('position') as THREE.BufferAttribute;
  points.forEach((p, n) => pos.setXYZ(n, p.x, p.y, p.z));
  pos.needsUpdate = true;
}

function disposeObject(obj: THREE.Line | THREE.Points): void {
  obj.geometry.dispose();
  (obj.material as THREE.Material).dispose();
}

/**
 * Finds what a screen position (normalised device coordinates) points at and stores it as the probe:
 * the nearest drawn cell in the cell views, or the exact analytic surface point in the geometry view.
 */
function resolveProbe(raycaster: THREE.Raycaster, camera: THREE.Camera, ndc: THREE.Vector2): void {
  const ui = useUi.getState();
  raycaster.setFromCamera(ndc, camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  const view = engine.view;
  if (ui.phase === 'main' && ui.viewMode !== 'geometry') {
    const filter = {
      showInterior: ui.showInterior, showRobotCells: ui.showRobotCells, showBodyCells: ui.showBodyCells, airFilter: ui.airFilter,
      isolateLevel: useTools.getState().isolateLevel, solid: ui.viewMode === 'spaxels',
    };
    const hit = pickCell(view.cells.values(), o, d, (c) => isCellShown(c, view.cells, view.parts, filter));
    if (hit) setProbe(hit.key, hit.point, hit.normal);
    else clearProbe();
    return;
  }
  const t = raycastParts(view.parts, o, d, MAX_RAY_MM);
  if (t === null) {
    clearProbe();
    return;
  }
  const at = (dist: number): Vec3 => ({ x: o.x + d.x * dist, y: o.y + d.y * dist, z: o.z + d.z * dist });
  const cell = findActiveCellAt({ cells: view.cells } as unknown as OccupancySnapshot, at(t + TIP_PROBE_MM));
  setProbe(cell?.key ?? null, at(t), { x: -d.x, y: -d.y, z: -d.z });
}

/** Resolves the cell (or bare surface point) under the cursor once per pointer / scene change. */
export function ProbeDriver() {
  const gl = useThree((s) => s.gl);
  const last = useRef('');

  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => { probe.clientX = e.clientX; probe.clientY = e.clientY; probe.inside = e.buttons === 0; };
    const leave = () => { probe.inside = false; clearProbe(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, [gl]);

  useFrame((state) => {
    const ui = useUi.getState();
    const guided = ui.sequence === 'presentation' || ui.sequence === 'conversion';
    if (!probe.inside || guided || ui.comparison) {
      clearProbe();
      last.current = '';
      return;
    }
    const cam = state.camera.position;
    const iso = useTools.getState().isolateLevel;
    const sig = [state.pointer.x, state.pointer.y, cam.x, cam.y, cam.z, engine.viewRevision, engine.version, ui.phase, ui.viewMode,
      ui.airFilter, ui.showRobotCells, ui.showBodyCells, ui.showInterior, iso].join('|');
    if (sig === last.current) return;
    last.current = sig;

    resolveProbe(state.raycaster, state.camera, state.pointer);
  });
  return null;
}

/** The probe needle: a line standing on the probed point plus the outline of the probed cell. */
export function ProbeNeedle() {
  const needle = useMemo(() => makeLine(PROBE_COLOR), []);
  const tip = useMemo(() => makeDots(PROBE_COLOR, 1, 7), []);
  const box = useRef<THREE.LineSegments>(null);
  const pop = useRef<{ key: number | null; scale: number }>({ key: null, scale: POP_REST_SCALE });
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), []);
  useEffect(() => () => { disposeObject(needle); disposeObject(tip); edges.dispose(); }, [needle, tip, edges]);

  useFrame(({ camera }, dt) => {
    const p = probe.point;
    const show = probe.inside && p !== null && useUi.getState().phase === 'main' && fx.silhouette < 0.5;
    needle.visible = show;
    tip.visible = show;
    if (box.current) box.current.visible = show && probe.key !== null;
    if (!show || !p) return;
    const n = probe.normal ?? { x: 0, y: 1, z: 0 };
    const len = camera.position.distanceTo(tmpTarget.set(p.x, p.y, p.z)) * NEEDLE_LENGTH_FACTOR;
    setPoints(needle, [p, { x: p.x + n.x * len, y: p.y + n.y * len, z: p.z + n.z * len }]);
    setPoints(tip, [p]);
    const measuring = useTools.getState().tool === 'measure';
    (needle.material as THREE.LineBasicMaterial).color.set(measuring ? MEASURE_COLOR : PROBE_COLOR);
    (tip.material as THREE.PointsMaterial).color.set(measuring ? MEASURE_COLOR : PROBE_COLOR);
    if (box.current && probe.key !== null) {
      const c = keyCenter(probe.key);
      box.current.position.set(c.x, c.y, c.z);
      if (probe.key !== pop.current.key) pop.current = { key: probe.key, scale: POP_START_SCALE };
      pop.current.scale += (POP_REST_SCALE - pop.current.scale) * Math.min(1, dt * POP_SETTLE_PER_SECOND);
      box.current.scale.setScalar(resolutionOf(unpackKey(probe.key).level) * pop.current.scale);
    }
  });

  return (
    <group>
      <primitive object={needle} />
      <primitive object={tip} />
      <lineSegments ref={box} geometry={edges} renderOrder={OVERLAY_ORDER} raycast={() => null} visible={false}>
        <lineBasicMaterial color={PROBE_COLOR} transparent opacity={0.9} depthTest={false} />
      </lineSegments>
    </group>
  );
}

function Dimension({ a, b }: { readonly a: Anchor; readonly b: Anchor }) {
  const line = useMemo(() => makeLine(MEASURE_COLOR), []);
  const dots = useMemo(() => makeDots(MEASURE_COLOR, 2, 6), []);
  useEffect(() => () => { disposeObject(line); disposeObject(dots); }, [line, dots]);
  useEffect(() => { setPoints(line, [a.point, b.point]); setPoints(dots, [a.point, b.point]); }, [line, dots, a, b]);
  const m = measureBetween(a.point, b.point);
  const mid: Vec3 = { x: (a.point.x + b.point.x) / 2, y: (a.point.y + b.point.y) / 2, z: (a.point.z + b.point.z) / 2 };
  return (
    <group>
      <primitive object={line} />
      <primitive object={dots} />
      <Html center position={toArray(mid)} className="dim-label" zIndexRange={[25, 0]}>
        <div>
          <b>{formatLength(m.distance)}</b>
          <span>Δx {formatDelta(m.dx)} · Δy {formatDelta(m.dy)} · Δz {formatDelta(m.dz)}</span>
        </div>
      </Html>
    </group>
  );
}

/** Line from the first anchor to the probe while the second anchor is being chosen. */
function RubberBand({ from }: { readonly from: Anchor }) {
  const line = useMemo(() => makeLine(MEASURE_COLOR), []);
  const dots = useMemo(() => makeDots(MEASURE_COLOR, 1, 6), []);
  const label = useRef<THREE.Group>(null);
  const text = useRef<HTMLElement>(null);
  useEffect(() => () => { disposeObject(line); disposeObject(dots); }, [line, dots]);
  useFrame(() => {
    const to = probe.inside ? probe.point : null;
    setPoints(dots, [from.point]);
    line.visible = to !== null;
    // drei's Html ignores the parent group's visibility, so the label box is hidden in the DOM.
    const labelBox = text.current?.parentElement;
    if (labelBox) labelBox.hidden = to === null;
    if (!to) return;
    setPoints(line, [from.point, to]);
    label.current?.position.set((from.point.x + to.x) / 2, (from.point.y + to.y) / 2, (from.point.z + to.z) / 2);
    if (text.current) text.current.textContent = formatLength(measureBetween(from.point, to).distance);
  });
  return (
    <group>
      <primitive object={line} />
      <primitive object={dots} />
      <group ref={label}>
        <Html center className="dim-label pending" zIndexRange={[25, 0]}><div><b ref={text} /></div></Html>
      </group>
    </group>
  );
}

/** User measurements: click two points with the measure tool. Shift snaps an anchor to the cell centre. */
export function MeasureLayer() {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const measurements = useTools((s) => s.measurements);
  const pending = useTools((s) => s.pending);

  useEffect(() => {
    const el = gl.domElement;
    let downX = 0, downY = 0;
    const down = (e: PointerEvent) => { downX = e.clientX; downY = e.clientY; };
    const click = (e: MouseEvent) => {
      const tools = useTools.getState();
      if (tools.tool !== 'measure' || useUi.getState().comparison) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_SLOP_PX) return;
      // Resolve at the exact click position rather than trusting the last rendered frame.
      const rect = el.getBoundingClientRect();
      const state = get();
      clickNdc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      resolveProbe(state.raycaster, state.camera, clickNdc);
      const p = probe.point;
      if (!p) return;
      const snapKey = e.shiftKey ? probe.key : null;
      tools.addAnchor({ point: snapKey !== null ? keyCenter(snapKey) : p, key: probe.key, snapped: snapKey !== null });
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('click', click);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('click', click);
    };
  }, [gl, get]);

  return (
    <group>
      {measurements.map((m) => <Dimension key={m.id} a={m.a} b={m.b} />)}
      {pending ? <RubberBand from={pending} /> : null}
    </group>
  );
}

/** Marks the world point behind the inspector row under the cursor. */
export function HighlightMarker() {
  const ring = useMemo(() => makeDots(HIGHLIGHT_COLOR, 1, 16), []);
  const core = useMemo(() => makeDots(PALETTE.background, 1, 8), []);
  useEffect(() => () => { disposeObject(ring); disposeObject(core); }, [ring, core]);
  useFrame(() => {
    const p = highlight.point;
    ring.visible = p !== null;
    core.visible = p !== null;
    if (!p) return;
    setPoints(ring, [p]);
    setPoints(core, [p]);
  });
  return (
    <group>
      <primitive object={ring} />
      <primitive object={core} />
    </group>
  );
}

/** Publishes how many millimetres one pixel covers at the orbit target, for the scale bar. */
export function ScaleProbe() {
  useFrame(({ camera, size }) => {
    const controls = getControls();
    if (!controls) return;
    controls.getTarget(tmpTarget);
    const cam = camera as THREE.PerspectiveCamera;
    viewScale.mmPerPx = mmPerPixel(cam.fov, cam.position.distanceTo(tmpTarget), size.height);
  });
  return null;
}

const GIZMO_AXES: readonly { readonly id: 'x' | 'y' | 'z'; readonly dir: Vec3; readonly color: string }[] = [
  { id: 'x', dir: { x: 1, y: 0, z: 0 }, color: PALETTE.axisX },
  { id: 'y', dir: { x: 0, y: 1, z: 0 }, color: PALETTE.axisY },
  { id: 'z', dir: { x: 0, y: 0, z: 1 }, color: PALETTE.axisZ },
];
const UP = new THREE.Vector3(0, 1, 0);
const GIZMO_REFERENCE_DISTANCE = 600;

function AxisArrow({ dir, color }: { readonly dir: Vec3; readonly color: string }) {
  const drag = useRef<{ start: Vec3; t0: number } | null>(null);
  const quaternion = useMemo(() => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(dir.x, dir.y, dir.z)), [dir]);
  // If the gizmo is removed mid-drag (panel closed, intro replayed), give the camera and cursor back.
  useEffect(() => () => {
    if (drag.current) {
      const controls = getControls();
      if (controls) controls.enabled = true;
    }
    document.body.style.cursor = '';
  }, []);
  const param = (e: ThreeEvent<PointerEvent>, origin: Vec3) => closestParamOnAxis(e.ray.origin, e.ray.direction, origin, dir);

  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const target = engine.scenario.id === 'manual' ? engine.fingertipTarget : null;
    const start = target ?? engine.view.human.fingertip;
    drag.current = { start, t0: param(e, start) ?? 0 };
    const controls = getControls();
    if (controls) controls.enabled = false;
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const t = param(e, d.start);
    if (t === null) return;
    const k = t - d.t0;
    engine.setManualTarget({ x: d.start.x + dir.x * k, y: d.start.y + dir.y * k, z: d.start.z + dir.z * k });
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    drag.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    const controls = getControls();
    if (controls) controls.enabled = true;
  };

  return (
    <group quaternion={quaternion}>
      <mesh position={[0, 27, 0]} renderOrder={OVERLAY_ORDER} raycast={() => null}>
        <cylinderGeometry args={[0.7, 0.7, 30, 8]} />
        <meshBasicMaterial color={color} depthTest={false} transparent />
      </mesh>
      <mesh position={[0, 46, 0]} renderOrder={OVERLAY_ORDER} raycast={() => null}>
        <coneGeometry args={[2.8, 8, 16]} />
        <meshBasicMaterial color={color} depthTest={false} transparent />
      </mesh>
      <mesh
        position={[0, 31, 0]}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'grab'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
      >
        <cylinderGeometry args={[4.5, 4.5, 40, 8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Axis-constrained fingertip handles, shown while the fingertip control panel is open. */
export function FingertipGizmo() {
  const open = useUi((s) => s.controlsOpen && s.phase === 'main');
  const group = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const tip = engine.view.human.fingertip;
    g.position.set(tip.x, tip.y, tip.z);
    g.scale.setScalar(Math.max(0.002, Math.min(4, camera.position.distanceTo(g.position) / GIZMO_REFERENCE_DISTANCE)));
  });
  if (!open) return null;
  return (
    <group ref={group}>
      {GIZMO_AXES.map((a) => <AxisArrow key={a.id} dir={a.dir} color={a.color} />)}
    </group>
  );
}
