import { useEffect, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { CameraControls, Environment, Lightformer } from '@react-three/drei';
import type CameraControlsImpl from 'camera-controls';
import * as THREE from 'three';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { BodyMeshes, MESH_LAYER } from '../visualization/BodyMeshes';
import { CellLayer, CELL_LAYER } from '../visualization/CellLayer';
import { CellAnnotation, FingertipHandle, ProximityLine, Trajectory } from '../visualization/Overlays';
import { FingertipGizmo, HighlightMarker, MeasureLayer, ProbeDriver, ProbeNeedle, ScaleProbe } from '../visualization/Tools3D';
import { stepFx } from '../visualization/fx';
import { stepSequence } from '../visualization/sequencer';
import { HandLattice, IntroLattice, Lighting, SpatialField, WorldAxes } from './Environment';
import { getControls, lookAtPoint, registerControls } from './cameraBus';
import { RoomScan } from './RoomScan';
import { focusOnParts } from '../geometry/raycast';
import { PALETTE } from '../visualization/palette';

const MAX_DT = 0.1;
const tmpTarget = new THREE.Vector3();

/** Advances fx, sequences and the simulation every animation frame; feeds camera zoom to adaptive refinement. */
/** Rolling timing statistics exposed for the performance overlay and automated checks. */
export const perfStats = { simMs: 0, frameMs: 0, fps: 0, cells: 0 };
declare global { interface Window { __spaxel?: { perf: typeof perfStats; engine: typeof engine; lookAtPoint: typeof lookAtPoint } } }
if (typeof window !== 'undefined') window.__spaxel = { perf: perfStats, engine, lookAtPoint };

function EngineDriver() {
  useFrame((state, dt) => {
    const d = Math.min(dt, MAX_DT);
    const seqDt = Math.min(dt, 0.5);
    stepFx(seqDt);
    stepSequence(seqDt);
    const t0 = performance.now();
    engine.update(d);
    const sim = performance.now() - t0;
    perfStats.simMs = perfStats.simMs * 0.9 + sim * 0.1;
    perfStats.frameMs = perfStats.frameMs * 0.9 + dt * 1000 * 0.1;
    perfStats.fps = 1000 / Math.max(1, perfStats.frameMs);
    perfStats.cells = engine.view.cells.size;
    const c = getControls();
    if (c) {
      c.getTarget(tmpTarget);
      const orbitDist = state.camera.position.distanceTo(tmpTarget);
      let dist = orbitDist;
      let focus = { x: tmpTarget.x, y: tmpTarget.y, z: tmpTarget.z };
      // Precision follows what you look at: refine on the surface under the cursor (or nearest to it).
      state.raycaster.setFromCamera(state.pointer, state.camera);
      const o = state.raycaster.ray.origin, dir = state.raycaster.ray.direction;
      const f = focusOnParts(engine.view.parts, o, dir, 12000);
      if (f) {
        focus = f.point;
        dist = f.distance;
      }
      engine.setCameraFocus(focus, dist);
      // Keep depth precision usable from metres down to sub-millimetre inspection.
      const cam = state.camera as THREE.PerspectiveCamera;
      const ref = Math.min(orbitDist, dist);
      const near = Math.min(5, Math.max(0.01, ref * 0.04));
      const far = Math.min(40000, Math.max(3000, ref * 600));
      if (Math.abs(cam.near - near) > near * 0.1 || cam.far !== far) {
        cam.near = near;
        cam.far = far;
        cam.updateProjectionMatrix();
      }
    }
  });
  return null;
}

/** Takes over rendering: full view normally, side-by-side geometry vs spaxels in comparison mode. */
function Renderer() {
  useFrame(({ gl, scene, camera, size }) => {
    const cam = camera as THREE.PerspectiveCamera;
    const comparison = useUi.getState().comparison;
    if (!comparison) {
      cam.layers.enableAll();
      gl.setScissorTest(false);
      gl.setViewport(0, 0, size.width, size.height);
      gl.render(scene, cam);
      return;
    }
    const w = size.width, h = size.height, half = Math.floor(w / 2);
    const aspect = cam.aspect;
    cam.aspect = half / h;
    cam.updateProjectionMatrix();
    gl.setScissorTest(true);
    cam.layers.set(0); cam.layers.enable(MESH_LAYER);
    gl.setViewport(0, 0, half, h); gl.setScissor(0, 0, half, h);
    gl.render(scene, cam);
    cam.layers.set(0); cam.layers.enable(CELL_LAYER); cam.layers.enable(MESH_LAYER + 30);
    gl.setViewport(half, 0, w - half, h); gl.setScissor(half, 0, w - half, h);
    gl.render(scene, cam);
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    cam.layers.enableAll();
    gl.setScissorTest(false);
  }, 1);
  return null;
}

/** Camera controls registered from inside the R3F tree, so the ref exists when registered. */
function CameraRig() {
  const controls = useRef<CameraControlsImpl>(null);
  useEffect(() => {
    registerControls(controls.current);
    void controls.current?.setLookAt(-520, 1580, 2650, -40, 1050, 40, false);
    return () => registerControls(null);
  }, []);
  return <CameraControls ref={controls} makeDefault minDistance={0.8} maxDistance={9000} smoothTime={0.45} draggingSmoothTime={0.12} dollyToCursor />;
}

export function SpaxelCanvas() {
  return (
    <Canvas
      shadows="soft"
      dpr={[1, 2]}
      camera={{ position: [-520, 1580, 2650], fov: 32, near: 5, far: 40000 }}
      gl={{ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
      onCreated={({ camera, raycaster, gl }) => {
        camera.layers.enableAll();
        raycaster.layers.enableAll();
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
      onPointerMissed={() => undefined}
      data-testid="viewport"
    >
      <color attach="background" args={[PALETTE.background]} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={1.6} position={[0, 6, -8]} scale={[12, 4, 1]} color="#ffffff" />
        <Lightformer form="rect" intensity={0.8} position={[-8, 3, 4]} scale={[6, 6, 1]} rotation-y={Math.PI / 2} color="#e6e6e6" />
        <Lightformer form="rect" intensity={0.6} position={[8, 2, 2]} scale={[6, 4, 1]} rotation-y={-Math.PI / 2} color="#ffffff" />
        <Lightformer form="ring" intensity={0.5} position={[0, 9, 0]} scale={4} rotation-x={Math.PI / 2} color="#ffffff" />
      </Environment>
      <Lighting />
      <RoomScan />
      <WorldAxes />
      <SpatialField />
      <IntroLattice />
      <HandLattice />
      <BodyMeshes entity="human" />
      <BodyMeshes entity="robot" />
      <CellLayer />
      <ProximityLine />
      <Trajectory />
      <FingertipHandle />
      <CellAnnotation />
      <FingertipGizmo />
      <ProbeDriver />
      <ProbeNeedle />
      <MeasureLayer />
      <HighlightMarker />
      <ScaleProbe />
      <CameraRig />
      <EngineDriver />
      <Renderer />
    </Canvas>
  );
}
