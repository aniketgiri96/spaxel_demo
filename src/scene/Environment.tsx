import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Grid, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { PALETTE } from '../visualization/palette';
import { fx } from '../visualization/fx';
import { engine } from '../state/engineRef';
import { worldToIndex, resolutionOf } from '../grid/hierarchy';
import { useUi } from '../state/uiStore';

/** Floor grid (50 mm minor / 500 mm major) and fixed world axes with labels. */
const noRaycast = () => null;

/** Polished lab floor with a faint millimetre grid (50 mm minor / 500 mm major). */
export function Ground() {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.5} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[14000, 9000]} />
        <meshStandardMaterial color="#070707" roughness={0.9} metalness={0} />
      </mesh>
      <Grid
        position={[0, 0.2, 0]}
        args={[14000, 9000]}
        cellSize={50}
        cellThickness={0.5}
        cellColor="#1F2022"
        sectionSize={500}
        sectionThickness={0.9}
        sectionColor="#303236"
        fadeDistance={6500}
        fadeStrength={1.8}
      />
    </group>
  );
}

const AXIS_LEN = 600;

export function WorldAxes() {
  const label = (text: string, color: string, pos: [number, number, number]) => (
    <Html position={pos} center className="axis-label" style={{ color }} zIndexRange={[10, 0]}>{text}</Html>
  );
  return (
    <group>
      <Line points={[[0, 1, 0], [AXIS_LEN, 1, 0]]} color={PALETTE.axisX} lineWidth={1.4} />
      <Line points={[[0, 1, 0], [0, AXIS_LEN + 1, 0]]} color={PALETTE.axisY} lineWidth={1.4} />
      <Line points={[[0, 1, 0], [0, 1, AXIS_LEN]]} color={PALETTE.axisZ} lineWidth={1.4} />
      <mesh position={[0, 1, 0]}>
        <sphereGeometry args={[7, 16, 16]} />
        <meshBasicMaterial color={PALETTE.fine} />
      </mesh>
      {label('X', PALETTE.axisX, [AXIS_LEN + 40, 1, 0])}
      {label('Y', PALETTE.axisY, [0, AXIS_LEN + 40, 0])}
      {label('Z', PALETTE.axisZ, [0, 1, AXIS_LEN + 40])}
      {label('O (0, 0, 0) mm', '#8C8C8C', [0, -10, 80])}
      {[100, 200, 300, 400, 500].map((t) => (
        <Line key={t} points={[[t, 1, -8], [t, 1, 8]]} color={PALETTE.axisX} lineWidth={1} transparent opacity={0.7} />
      ))}
    </group>
  );
}

export function latticeGeometry(min: THREE.Vector3, max: THREE.Vector3, step: number): THREE.BufferGeometry {
  const pts: number[] = [];
  for (let x = min.x; x <= max.x + 1e-6; x += step)
    for (let y = min.y; y <= max.y + 1e-6; y += step) pts.push(x, y, min.z, x, y, max.z);
  for (let x = min.x; x <= max.x + 1e-6; x += step)
    for (let z = min.z; z <= max.z + 1e-6; z += step) pts.push(x, min.y, z, x, max.y, z);
  for (let y = min.y; y <= max.y + 1e-6; y += step)
    for (let z = min.z; z <= max.z + 1e-6; z += step) pts.push(min.x, y, z, max.x, y, z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

/** Transparent 50 mm spatial field spanning the interaction volume between the entities (grid-aligned). */
export function SpatialField() {
  const ref = useRef<THREE.LineSegments>(null);
  const geom = useMemo(() => latticeGeometry(new THREE.Vector3(-150, 950, -150), new THREE.Vector3(450, 1450, 350), 50), []);
  useFrame(() => {
    const m = ref.current?.material as THREE.LineBasicMaterial | undefined;
    if (!m) return;
    const mode = useUi.getState().viewMode;
    const intro = fx.introGrid;
    m.opacity = Math.max(intro * 0.16, mode === 'geometry' ? 0.025 : 0.05);
  });
  return (
    <lineSegments ref={ref} geometry={geom} raycast={() => null}>
      <lineBasicMaterial color={PALETTE.cyan} transparent opacity={0.05} depthWrite={false} />
    </lineSegments>
  );
}

/** Large grid between the silhouettes for the intro sequence. */
export function IntroLattice() {
  const ref = useRef<THREE.LineSegments>(null);
  const geom = useMemo(() => latticeGeometry(new THREE.Vector3(-700, 0, -400), new THREE.Vector3(700, 1900, 400), 100), []);
  useFrame(() => {
    const l = ref.current;
    if (!l) return;
    (l.material as THREE.LineBasicMaterial).opacity = fx.introGrid * 0.1;
    l.visible = fx.introGrid > 0.01;
  });
  return (
    <lineSegments ref={ref} geometry={geom} raycast={() => null}>
      <lineBasicMaterial color={PALETTE.cyan} transparent opacity={0} depthWrite={false} />
    </lineSegments>
  );
}

/** Lattice at the current resolution around the hand during geometry → spaxel conversion. */
export function HandLattice() {
  const ref = useRef<THREE.LineSegments>(null);
  const built = useRef('');
  useFrame(() => {
    const l = ref.current;
    if (!l) return;
    const op = fx.handGridOpacity;
    l.visible = op > 0.01;
    (l.material as THREE.LineBasicMaterial).opacity = op * 0.16;
    if (!l.visible) return;
    const level = engine.mode === 'coarse' ? 0 : 1;
    const step = resolutionOf(level);
    const c = engine.view.human.palmCenter;
    const idx = worldToIndex(c, level);
    const span = level === 0 ? 2 : 7;
    const sig = `${level}:${idx.i}:${idx.j}:${idx.k}`;
    if (sig === built.current) return;
    built.current = sig;
    const min = new THREE.Vector3((idx.i - span) * step, (idx.j - span) * step, (idx.k - span) * step);
    const max = new THREE.Vector3((idx.i + span + 1) * step, (idx.j + span + 1) * step, (idx.k + span + 1) * step);
    l.geometry.dispose();
    l.geometry = latticeGeometry(min, max, step);
  });
  return (
    <lineSegments ref={ref} raycast={() => null} visible={false}>
      <lineBasicMaterial color={PALETTE.fine} transparent opacity={0} depthWrite={false} />
    </lineSegments>
  );
}

export function Lighting() {
  return (
    <>
      <hemisphereLight args={['#c9c9c9', '#050505', 0.55]} />
      <directionalLight
        position={[-1800, 3600, 2400]}
        intensity={2.1}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-1600}
        shadow-camera-right={1600}
        shadow-camera-top={2200}
        shadow-camera-bottom={-400}
        shadow-camera-near={100}
        shadow-camera-far={9000}
        shadow-bias={-0.0004}
        onUpdate={(l) => l.shadow.camera.layers.enableAll()}
      />
      <directionalLight position={[2600, 1600, -1800]} intensity={0.9} color="#C9CED6" />
      <pointLight position={[100, 1500, 900]} intensity={180000} distance={3200} decay={2} color="#FFFFFF" />
    </>
  );
}
