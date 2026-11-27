import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three-stdlib';
import type { Part } from '../geometry/primitives';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import type { ViewMode } from '../state/uiStore';
import { useTools } from '../state/toolStore';
import { dockPatch } from '../tools/dock';
import { fx } from './fx';
import { PALETTE, SURFACE_COLOR } from './palette';
import { focusSelection } from '../scene/cameraBus';
import type { Selection } from '../simulation/engine';

export const MESH_LAYER = 1;
const UP = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();
const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3();
/** Intro silhouette colour: slightly lighter than the first art direction so the figures read against the dark scene. */
const SIL_COLOR = new THREE.Color('#262626');

function geometryFor(part: Part): THREE.BufferGeometry {
  const s = part.shape;
  if (s.kind === 'capsule') {
    const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z);
    // Facet sagitta ≤ ~0.02 mm on hand parts so the mesh agrees with sub-millimetre spaxels when zoomed in.
    const tol = part.group === 'hand' || part.group.startsWith('finger:') ? 0.02 : 0.15;
    const radial = Math.min(128, Math.max(16, Math.ceil(Math.PI / Math.acos(1 - Math.min(0.5, tol / s.radius)))));
    return new THREE.CapsuleGeometry(s.radius, len, Math.ceil(radial / 4), radial);
  }
  const hand = part.group === 'hand';
  return new RoundedBoxGeometry(s.half.x * 2, s.half.y * 2, s.half.z * 2, hand ? 16 : 8, s.round);
}

function applyTransform(obj: THREE.Object3D, part: Part): void {
  const s = part.shape;
  if (s.kind === 'capsule') {
    obj.position.set((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2, (s.a.z + s.b.z) / 2);
    tmpDir.set(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z);
    if (tmpDir.lengthSq() > 1e-9) obj.quaternion.setFromUnitVectors(UP, tmpDir.normalize());
    return;
  }
  const [ax, ay, az] = s.axes;
  tmpMat.makeBasis(bx.set(ax.x, ax.y, ax.z), by.set(ay.x, ay.y, ay.z), bz.set(az.x, az.y, az.z));
  obj.quaternion.setFromRotationMatrix(tmpMat);
  obj.position.set(s.center.x, s.center.y, s.center.z);
}

function isSelected(sel: Selection, part: Part): boolean {
  switch (sel.kind) {
    case 'fingertip': return part.id === 'human.hand.r.index.distal';
    case 'entity': return part.entityId === sel.entityId;
    case 'group': return part.group === sel.group;
    case 'part': return part.id === sel.partId;
    case 'spaxel': return false;
  }
}

function selectionForClick(part: Part, altKey: boolean): Selection {
  if (part.entityId === 'robot') return { kind: 'part', partId: part.id };
  if (altKey) return { kind: 'part', partId: part.id };
  if (part.group.startsWith('finger:')) return { kind: 'group', group: part.group };
  if (part.group === 'hand') return { kind: 'group', group: 'hand' };
  return { kind: 'entity', entityId: 'human' };
}

const VIEW_OPACITY: Record<ViewMode, number> = { geometry: 1, hybrid: 1, spaxels: 0, splats: 0 };

interface Props {
  readonly entity: 'human' | 'robot';
}

/** Renders the procedural entity from the same primitives used by the spatial engine. */
export function BodyMeshes({ entity }: Props) {
  const camera = useThree((s) => s.camera);
  const parts = useMemo(() => engine.view.parts.filter((p) => p.entityId === entity), [entity]);
  const mats = useMemo(() => {
    const base = entity === 'human'
      ? new THREE.MeshPhysicalMaterial({ color: PALETTE.ivory, roughness: 0.62, metalness: 0, sheen: 0.4, sheenColor: new THREE.Color('#fff3e6'), transparent: true })
      : new THREE.MeshPhysicalMaterial({ color: PALETTE.graphite, roughness: 0.34, metalness: 0.82, clearcoat: 0.35, clearcoatRoughness: 0.3, transparent: true });
    const titanium = base.clone();
    titanium.color = new THREE.Color(PALETTE.titanium);
    titanium.roughness = 0.28;
    const highlight = base.clone();
    highlight.emissive = new THREE.Color(PALETTE.cyan);
    highlight.emissiveIntensity = 0.22;
    const wire = new THREE.MeshBasicMaterial({ color: PALETTE.fine, wireframe: true, transparent: true, opacity: 0, depthWrite: false });
    // Human: one material per surface kind (skin, shirt, trousers, shoes, hair, eyes).
    const surfaces = entity === 'human'
      ? Object.entries(SURFACE_COLOR).map(([name, hex]) => {
          const mat = base.clone();
          mat.color = new THREE.Color(hex);
          if (name === 'skin') { mat.roughness = 0.55; mat.sheen = 0.25; }
          if (name === 'hair' || name === 'shoe') { mat.roughness = 0.8; mat.sheen = 0; }
          return { name, mat, color: new THREE.Color(hex) };
        })
      : [];
    return { base, titanium, highlight, wire, surfaces, baseColor: base.color.clone(), tiColor: titanium.color.clone() };
  }, [entity]);
  const geometries = useMemo(() => parts.map(geometryFor), [parts]);
  useEffect(() => () => {
    geometries.forEach((g) => g.dispose());
    [mats.base, mats.titanium, mats.highlight, mats.wire, ...mats.surfaces.map((x) => x.mat)].forEach((m) => m.dispose());
  }, [geometries, mats]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);  const wires = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(() => {
    const all = engine.view.parts.filter((p) => p.entityId === entity);
    const ui = useUi.getState();
    const sel = engine.selection;
    let opacity = Math.min(1, (ui.comparison ? 1 : VIEW_OPACITY[ui.viewMode]) * fx.meshOpacity);
    // X-ray an entity when it sits between the camera and the interaction region (side views).
    if (entity === 'robot' && camera.position.x > 600 && Math.abs(camera.position.z) < 1400) opacity = Math.min(opacity, 0.22);
    if (entity === 'human' && camera.position.x < -900 && Math.abs(camera.position.z) < 1400) opacity = Math.min(opacity, 0.22);
    const sil = fx.silhouette;
    const { base, titanium, highlight, wire } = mats;
    for (const m of [base, highlight, titanium, ...mats.surfaces.map((x) => x.mat)]) {
      m.opacity = opacity;
      m.depthWrite = opacity > 0.95;
    }
    for (const x of mats.surfaces) x.mat.color.copy(x.color).lerp(SIL_COLOR, sil);
    base.color.copy(mats.baseColor).lerp(SIL_COLOR, sil);
    titanium.color.copy(mats.tiColor).lerp(SIL_COLOR, sil);
    highlight.color.copy(base.color);
    highlight.emissiveIntensity = 0.24 * fx.highlight * (1 - sil);
    wire.opacity = fx.wireOpacity * 0.55;
    all.forEach((part, n) => {
      const mesh = meshes.current[n];
      if (!mesh) return;
      applyTransform(mesh, part);
      const useTi = entity === 'robot' && /actuator|forearm|head|hand|digit|thumb/i.test(part.name);
      const surface = part.surface ? mats.surfaces.find((x) => x.name === part.surface)?.mat : undefined;
      mesh.material = isSelected(sel, part) ? highlight : useTi ? titanium : surface ?? base;
      mesh.visible = opacity > 0.01;
      const w = wires.current[n];
      if (w) {
        applyTransform(w, part);
        w.visible = wire.opacity > 0.01 && (part.group === 'hand' || part.group.startsWith('finger:'));
      }
    });
  });

  const select = (part: Part, e: ThreeEvent<MouseEvent>, focus: boolean) => {
    // The measure tool owns clicks while it is active (see MeasureLayer).
    if (useTools.getState().tool === 'measure') return;
    e.stopPropagation();
    engine.setSelection(selectionForClick(part, e.altKey));
    useUi.getState().set(dockPatch('inspector'));
    if (focus) focusSelection();
  };

  return (
    <group>
      {parts.map((p, n) => (
        <group key={p.id}>
          <mesh
            ref={(m) => { meshes.current[n] = m; m?.layers.set(MESH_LAYER); }}
            geometry={geometries[n]}
            material={mats.base}
            castShadow
            receiveShadow
            onClick={(e) => select(p, e, false)}
            onDoubleClick={(e) => select(p, e, true)}
            onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
            onPointerOut={() => { document.body.style.cursor = ''; }}
            userData={{ partId: p.id }}
          />
          <mesh ref={(m) => { wires.current[n] = m; m?.layers.set(MESH_LAYER); }} geometry={geometries[n]} material={mats.wire} raycast={() => null} visible={false} />
        </group>
      ))}
    </group>
  );
}
