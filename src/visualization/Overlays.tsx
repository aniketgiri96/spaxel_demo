import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { PALETTE } from './palette';
import { PROXIMITY_LABEL, PROXIMITY_ORDER } from '../temporal/proximity';
import type { ProximityState } from '../spatial/types';
import { fx } from './fx';
import { probe } from '../state/toolStore';
import { getControls } from '../scene/cameraBus';
import { keyCenter, keyToId, resolutionOf, unpackKey } from '../grid/hierarchy';
import { selectedCellKey } from '../inspector/inspect';
import { materialFill } from '../occupancy/fill';
import { coordinateDigits, formatResolution } from '../spatial/units';

export function stateColor(s: ProximityState): string {
  if (s === 'contact') return PALETTE.contact;
  if (PROXIMITY_ORDER.indexOf(s) >= PROXIMITY_ORDER.indexOf('interaction')) return PALETTE.amber;
  return PALETTE.cyan;
}

/** Continuous closest-point measurement between the hand and the robot. */
export function ProximityLine() {
  const line = useRef<THREE.Line>(null);
  const lineGeom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
    return g;
  }, []);
  const lineMat = useMemo(() => new THREE.LineDashedMaterial({ color: PALETTE.cyan, dashSize: 4, gapSize: 3, depthTest: false, transparent: true }), []);
  useEffect(() => () => { lineGeom.dispose(); lineMat.dispose(); }, [lineGeom, lineMat]);
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  const labelPos = useRef<THREE.Group>(null);
  const text = useRef<HTMLDivElement>(null);
  const color = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const r = engine.view.record;
    const { humanPoint: h, robotPoint: p } = r.proximity;
    const visible = useUi.getState().phase === 'main' && fx.silhouette < 0.5;
    for (const o of [line.current, a.current, b.current, labelPos.current]) if (o) o.visible = visible;
    if (!visible) return;
    color.set(stateColor(r.state));
    if (line.current) {
      const pos = lineGeom.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, h.x, h.y, h.z);
      pos.setXYZ(1, p.x, p.y, p.z);
      pos.needsUpdate = true;
      lineGeom.computeBoundingSphere();
      lineMat.color.copy(color);
      line.current.computeLineDistances();
    }
    a.current?.position.set(h.x, h.y, h.z);
    b.current?.position.set(p.x, p.y, p.z);
    for (const m of [a.current, b.current]) (m?.material as THREE.MeshBasicMaterial | undefined)?.color.copy(color);
    labelPos.current?.position.set((h.x + p.x) / 2, Math.min(h.y, p.y) - 22, (h.z + p.z) / 2);
    if (text.current) {
      text.current.textContent = `${r.proximity.distanceMm.toFixed(1)} mm · ${PROXIMITY_LABEL[r.state]}`;
      text.current.style.color = stateColor(r.state);
    }
  });
  return (
    <group>
      {/* @ts-expect-error -- R3F <line> maps to THREE.Line (not the SVG element) */}
      <line ref={line} geometry={lineGeom} material={lineMat} renderOrder={10} frustumCulled={false} raycast={() => null} />
      <mesh ref={a} renderOrder={11}><sphereGeometry args={[2.6, 16, 16]} /><meshBasicMaterial depthTest={false} /></mesh>
      <mesh ref={b} renderOrder={11}><sphereGeometry args={[2.6, 16, 16]} /><meshBasicMaterial depthTest={false} /></mesh>
      <group ref={labelPos}>
        <Html center className="measure-label" zIndexRange={[20, 0]}><div ref={text} data-testid="distance-label" /></Html>
      </group>
    </group>
  );
}

const TRAIL_MAX = 2000;

/** Fingertip path from temporal history. */
export function Trajectory() {
  const ref = useRef<THREE.Line>(null);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
    return g;
  }, []);
  const last = useRef('');
  useFrame(() => {
    const l = ref.current;
    if (!l) return;
    const ui = useUi.getState();
    l.visible = ui.showTrajectory && ui.phase === 'main';
    if (!l.visible) return;
    const sig = `${engine.view.frameId}:${engine.store.length}:${engine.scenario.id}`;
    if (sig === last.current) return;
    last.current = sig;
    const pts = engine.trail(TRAIL_MAX - 1);
    const arr = (geom.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    pts.forEach((p, n) => { arr[n * 3] = p.x; arr[n * 3 + 1] = p.y; arr[n * 3 + 2] = p.z; });
    geom.setDrawRange(0, pts.length);
    geom.getAttribute('position').needsUpdate = true;
    geom.computeBoundingSphere();
  });
  return (
    // @ts-expect-error -- R3F <line> maps to THREE.Line (not the SVG element)
    <line ref={ref} geometry={geom} frustumCulled={false} raycast={() => null}>
      <lineBasicMaterial color={PALETTE.fine} transparent opacity={0.75} />
    </line>
  );
}

/** Draggable fingertip handle (manual 3D drag interaction). */
export function FingertipHandle() {
  const ref = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const dragging = useRef(false);
  const plane = useMemo(() => new THREE.Plane(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const offset = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const tip = engine.view.human.fingertip;
    g.position.set(tip.x, tip.y, tip.z);
    g.visible = useUi.getState().phase === 'main' && fx.silhouette < 0.5;
    ring.current?.lookAt(camera.position);
    const s = Math.max(0.0005, Math.min(4, camera.position.distanceTo(g.position) / 600));
    g.scale.setScalar(s);
  });
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragging.current = true;
    const ctl = getControls();
    if (ctl) ctl.enabled = false;
    const tip = engine.view.human.fingertip;
    const n = new THREE.Vector3();
    camera.getWorldDirection(n);
    plane.setFromNormalAndCoplanarPoint(n, new THREE.Vector3(tip.x, tip.y, tip.z));
    if (e.ray.intersectPlane(plane, hit)) offset.set(tip.x - hit.x, tip.y - hit.y, tip.z - hit.z);
    else offset.set(0, 0, 0);
    engine.setSelection({ kind: 'fingertip' });
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!dragging.current) return;
    e.stopPropagation();
    if (e.ray.intersectPlane(plane, hit)) engine.setManualTarget({ x: hit.x + offset.x, y: hit.y + offset.y, z: hit.z + offset.z });
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    dragging.current = false;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    const ctl = getControls();
    if (ctl) ctl.enabled = true;
  };
  return (
    <group ref={ref}>
      <mesh
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'grab'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
        renderOrder={12}
      >
        <sphereGeometry args={[9, 16, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={ring} renderOrder={12} raycast={() => null}>
        <ringGeometry args={[7, 8.4, 40]} />
        <meshBasicMaterial color={PALETTE.fine} transparent opacity={0.9} depthTest={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** Highlighted cell + coordinate annotation (intro and conversion sequences, and spaxel selection). */
export function CellAnnotation() {
  const box = useRef<THREE.LineSegments>(null);
  const label = useRef<THREE.Group>(null);
  const text = useRef<HTMLDivElement>(null);
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), []);
  useFrame(() => {
    const b = box.current;
    const l = label.current;
    if (!b || !l) return;
    const ui = useUi.getState();
    const key = ui.phase === 'intro' ? introCubeKey() : selectedCellKey(engine);
    const show = key !== null && (ui.phase === 'intro' ? fx.introCube > 0.01 : ui.viewMode !== 'geometry' || ui.comparison);
    (b.material as THREE.LineBasicMaterial).color.set(ui.viewMode === 'spaxels' && ui.phase !== 'intro' ? '#0B1220' : '#F2FBFF');
    b.visible = show;
    l.visible = show && (ui.phase === 'intro' ? fx.introCube > 0.6 : true);
    if (!show || key === null) return;
    const u = unpackKey(key);
    const c = keyCenter(key);
    const r = resolutionOf(u.level);
    const dg = coordinateDigits(u.level);
    const annotated = engine.view.cells.get(key);
    const fill = annotated ? materialFill(annotated, engine.view.parts) : null;
    b.position.set(c.x, c.y, c.z);
    b.scale.setScalar(r * 1.02);
    (b.material as THREE.LineBasicMaterial).opacity = ui.phase === 'intro' ? fx.introCube : 1;
    l.position.set(c.x, c.y + r * 1.2, c.z);
    if (text.current) {
      text.current.innerHTML =
        `<b>${keyToId(key)}</b><span>${formatResolution(u.level)} cube · i ${u.i} j ${u.j} k ${u.k}</span>` +
        `<span>X ${c.x.toFixed(dg)} · Y ${c.y.toFixed(dg)} · Z ${c.z.toFixed(dg)} mm</span>` +
        (fill !== null ? `<span>Material fill ${(fill * 100).toFixed(1)}%</span>` : '');
    }
  });
  return (
    <group>
      <lineSegments ref={box} geometry={edges} renderOrder={13} raycast={() => null}>
        <lineBasicMaterial color="#F2FBFF" transparent depthTest={false} />
      </lineSegments>
      <group ref={label}>
        <Html className="cell-annotation" zIndexRange={[30, 0]}><div ref={text} data-testid="cell-annotation" /></Html>
      </group>
    </group>
  );
}

/** Level-0 cell containing the index fingertip — the cube featured in the intro. */
export function introCubeKey(): number | null {
  // The lit cell follows the cursor when it is over a body, and rests on the fingertip otherwise.
  if (probe.inside && probe.key !== null) return probe.key;
  return engine.view.record.fingertipCellKey;
}
