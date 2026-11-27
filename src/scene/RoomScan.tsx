import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { engine } from '../state/engineRef';
import { useUi } from '../state/uiStore';
import { ENV_CELL_MM, envIndex, envKey, voxelizeTriangles } from '../occupancy/environment';
import { KEEP_OUT_CELLS, LOOKAHEAD_CELLS, lookAhead, robotBodyCells } from '../simulation/sharedSpace';
import { PALETTE } from '../visualization/palette';
import { latticeGeometry } from './Environment';

/**
 * The real room. "Blue Room (Le Salon Bleu), Musée de la Chasse et de la Nature, Paris" — photogrammetry
 * scan by mauricesvay, CC BY 4.0 (https://doi.org/10.5281/zenodo.10288364, originally published on Sketchfab).
 */
export const ROOM_URL = '/room/blue-room.glb';
export const ROOM_CREDIT = 'Room scan: “Blue Room”, Musée de la Chasse et de la Nature — mauricesvay, CC BY 4.0';

/** Scan point (metres) placed at the scene origin: a spot on the open floor, with the floor at y = 0. */
const ROOM_ORIGIN_M = new THREE.Vector3(-1.0, -1.4, -1.0);
const ROOM_MATRIX = new THREE.Matrix4().makeScale(1000, 1000, 1000).multiply(new THREE.Matrix4().makeTranslation(-ROOM_ORIGIN_M.x, -ROOM_ORIGIN_M.y, -ROOM_ORIGIN_M.z));

const noRaycast = () => null;
export const MARGIN_MM = KEEP_OUT_CELLS * ENV_CELL_MM;
/** Shared between the components below: the room's cells, filled once the scan has loaded. */
const room: { cells: Set<number> | null } = { cells: null };

function ScanMesh() {
  const gltf = useGLTF(ROOM_URL);
  const group = useRef<THREE.Group>(null);
  const scene = useMemo(() => {
    const s = gltf.scene.clone(true);
    s.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.raycast = noRaycast;
      // Interior scan: cull back faces so the room can be viewed from outside like a cut-away.
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.side = THREE.FrontSide;
    });
    return s;
  }, [gltf]);

  // Turn the scanned surfaces into 50 mm cells once, and hand them to the engine as the robot's obstacles.
  useEffect(() => {
    const cells = new Set<number>();
    const m = new THREE.Matrix4();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      m.multiplyMatrices(ROOM_MATRIX, mesh.matrixWorld);
      voxelizeTriangles(mesh.geometry.getAttribute('position').array, mesh.geometry.index?.array ?? null, m.elements, cells);
    });
    room.cells = cells;
    engine.environment = cells;
    return () => { room.cells = null; engine.environment = null; };
  }, [gltf]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const ui = useUi.getState();
    // The room is always shown as the real scan and is never drawn as spaxels: only the person and the robot are.
    // (Its 50 mm cells are still kept in memory as the robot's obstacles.)
    const opacity = ui.phase === 'intro' ? 0.35 : 1;
    g.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const transparent = opacity < 0.999;
        if (mat.transparent !== transparent) { mat.transparent = transparent; mat.needsUpdate = true; }
        mat.opacity = opacity;
        mat.depthWrite = !transparent;
      }
    });
  });

  return <group ref={group} matrix={ROOM_MATRIX} matrixAutoUpdate={false}><primitive object={scene} /></group>;
}

/** Spacing of the room-wide air grid: 5 cells of 50 mm, so its lines coincide with the fine grid between the two bodies. */
const AIR_GRID_MM = 250;
const AIR_GRID_OPACITY = 0.1;

/**
 * The air of the whole room as a grid: the same lattice that is drawn between the person and the robot,
 * continued wall to wall and floor to ceiling at a coarser spacing, so empty space reads as addressable too.
 */
function RoomAir() {
  const ref = useRef<THREE.LineSegments>(null);
  const built = useRef<Set<number> | null>(null);
  useEffect(() => () => { ref.current?.geometry.dispose(); }, []);

  useFrame(() => {
    const l = ref.current;
    if (!l) return;
    l.visible = useUi.getState().phase === 'main' && room.cells !== null;
    if (!room.cells || built.current === room.cells) return;
    built.current = room.cells;
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const key of room.cells) {
      const { i, j, k } = envIndex(key);
      min.min(tmpCell.set(i, j, k));
      max.max(tmpCell);
    }
    const snap = (cells: number, round: (n: number) => number) => round((cells * ENV_CELL_MM) / AIR_GRID_MM) * AIR_GRID_MM;
    l.geometry.dispose();
    l.geometry = latticeGeometry(
      new THREE.Vector3(snap(min.x, Math.ceil), Math.max(0, snap(min.y, Math.ceil)), snap(min.z, Math.ceil)),
      new THREE.Vector3(snap(max.x + 1, Math.floor), snap(max.y + 1, Math.floor), snap(max.z + 1, Math.floor)),
      AIR_GRID_MM,
    );
  });

  return (
    <lineSegments ref={ref} raycast={noRaycast} visible={false} frustumCulled={false}>
      <lineBasicMaterial color={PALETTE.cyan} transparent opacity={AIR_GRID_OPACITY} depthWrite={false} />
    </lineSegments>
  );
}
const tmpCell = new THREE.Vector3();

/** Shared by the floor tiles and the labels: where the keep-out zone and the robot's free strip are this frame. */
const planInfo = { keepOutEdgeX: 0, keepOutZ: 0, stripFrontX: 0, stripZ: 0, valid: false };

const TILE_CAPACITY = 6000;
/** The scanned floor is uneven by a few centimetres; the plan is drawn just above it. */
const TILE_Y = 60;
const COLOR = { free: new THREE.Color(PALETTE.cyan), blocked: new THREE.Color(PALETTE.contact), keepOut: new THREE.Color(PALETTE.contact) };

/**
 * The plan drawn on the floor, straight from the cells: red tiles are the keep-out zone around the person,
 * and the strip ahead of the robot is its look-ahead — accent where the cells are free, red where they are not.
 */
function PlanTiles() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(TILE_CAPACITY * 4), 4));
    return g;
  }, []);
  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'attribute vec4 aTile; varying vec4 vTile; varying vec2 vUv; void main(){ vTile = aTile; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec4 vTile; varying vec2 vUv; void main(){ vec2 e = abs(vUv - 0.5) * 2.0; float edge = smoothstep(0.86, 0.96, max(e.x, e.y)); gl_FragColor = vec4(vTile.rgb, vTile.a * mix(0.55, 1.0, edge)); #include <colorspace_fragment> }'.replace('#include', '\n#include').replace('> }', '>\n}'),
  }), []);
  const stamp = useRef('');
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const ui = useUi.getState();
    const view = engine.view;
    const plan = view.record.plan;
    m.visible = ui.phase === 'main' && plan !== undefined;
    if (!m.visible) return;
    const sig = `${engine.viewRevision}|${room.cells?.size ?? 0}`;
    if (sig === stamp.current) return;
    stamp.current = sig;
    const tip = view.record.fingertip;
    const keepOut = engine.keepOutFor(view.cells, `view:${view.frameId}:${tip.x.toFixed(2)},${tip.y.toFixed(2)},${tip.z.toFixed(2)}`);
    const robot = robotBodyCells(view.parts);
    const mat = m.instanceMatrix.array as Float32Array;
    const tile = geometry.getAttribute('aTile').array as Float32Array;
    let n = 0;
    const put = (i: number, k: number, c: THREE.Color, a: number, y: number) => {
      if (n >= TILE_CAPACITY) return;
      const o = n * 16;
      mat.fill(0, o, o + 16);
      mat[o] = mat[o + 5] = mat[o + 10] = ENV_CELL_MM * 0.94;
      mat[o + 12] = (i + 0.5) * ENV_CELL_MM; mat[o + 13] = y; mat[o + 14] = (k + 0.5) * ENV_CELL_MM; mat[o + 15] = 1;
      tile[n * 4] = c.r; tile[n * 4 + 1] = c.g; tile[n * 4 + 2] = c.b; tile[n * 4 + 3] = a;
      n++;
    };
    // Keep-out footprint: every floor tile that has a keep-out cell above it.
    const foot = new Set<number>();
    for (const key of keepOut) { const c = envIndex(key); foot.add(envKey(c.i, 0, c.k)); }
    let edgeI = -Infinity, maxK = -Infinity;
    for (const key of foot) { const c = envIndex(key); put(c.i, c.k, COLOR.keepOut, 0.34, TILE_Y); if (c.i > edgeI) edgeI = c.i; if (c.k > maxK) maxK = c.k; }
    planInfo.keepOutEdgeX = (edgeI + 1) * ENV_CELL_MM;
    planInfo.keepOutZ = (maxK + 1) * ENV_CELL_MM;
    // Look-ahead strip: the robot's footprint slid forward cell by cell.
    const cols = new Map<number, number>();
    for (const key of robot) { const c = envIndex(key); cols.set(c.k, Math.min(cols.get(c.k) ?? Infinity, c.i)); }
    const free = lookAhead(robot, keepOut, room.cells).freeCells;
    for (const [k, front] of cols) {
      for (let s = 1; s <= LOOKAHEAD_CELLS; s++) {
        if (foot.has(envKey(front - s, 0, k)) && s > free) break;
        put(front - s, k, s <= free ? COLOR.free : COLOR.blocked, s <= free ? 0.42 : 0.6, TILE_Y + 4);
        if (s > free + 2) break;
      }
    }
    let frontI = Infinity, stripK = -Infinity;
    for (const [k, front] of cols) { if (front < frontI) frontI = front; if (k > stripK) stripK = k; }
    planInfo.stripFrontX = frontI * ENV_CELL_MM;
    planInfo.stripZ = (stripK + 1) * ENV_CELL_MM;
    planInfo.valid = true;
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    geometry.getAttribute('aTile').needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[geometry, material, TILE_CAPACITY]} frustumCulled={false} raycast={noRaycast} renderOrder={3} />;
}

const TRAIL_MAX = 2000;
const STATE_TEXT: Record<string, string> = {
  advancing: 'Robot advancing — cells ahead are free',
  slowing: 'Robot slowing — free cells running out',
  holding: 'Robot holding — next cells are blocked',
  retreating: 'Robot retreating — keep-out zone reached it',
};

/**
 * Makes the interaction readable: the path the robot has walked (from recorded history), a label on the
 * keep-out zone, and a label at the robot saying what it is doing and what blocks it.
 */
function PlanOverlay() {
  const line = useRef<THREE.Line>(null);
  const zone = useRef<THREE.Group>(null);
  const bot = useRef<THREE.Group>(null);
  const zoneText = useRef<HTMLDivElement>(null);
  const botText = useRef<HTMLDivElement>(null);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_MAX * 3), 3));
    return g;
  }, []);
  const stamp = useRef('');
  useEffect(() => () => geom.dispose(), [geom]);

  useFrame(() => {
    const ui = useUi.getState();
    const rec = engine.view.record;
    const plan = rec.plan;
    const show = ui.phase === 'main' && plan !== undefined && planInfo.valid;
    if (line.current) line.current.visible = show && ui.showTrajectory;
    if (zone.current) zone.current.visible = show;
    if (bot.current) bot.current.visible = show;
    if (!show || !plan) return;
    // Robot label floats above its head; the keep-out label sits at knee height on the zone's edge facing the robot.
    zone.current?.position.set(planInfo.keepOutEdgeX - 40, 330, 0);
    bot.current?.position.set((rec.robot.rootX ?? 0), 1930, 0);
    if (zoneText.current) zoneText.current.innerHTML = `<b>Keep-out zone</b><span>cells the person occupies + ${MARGIN_MM} mm</span>`;
    if (botText.current) {
      const free = plan.freeMm >= LOOKAHEAD_CELLS * ENV_CELL_MM ? `≥ ${LOOKAHEAD_CELLS * ENV_CELL_MM}` : plan.freeMm.toFixed(0);
      const by = plan.blockedBy === 'person' ? 'the person’s keep-out zone' : plan.blockedBy === 'room' ? 'the room (furniture / wall cells)' : 'nothing';
      botText.current.innerHTML = `<b>${STATE_TEXT[plan.state] ?? plan.state}</b><span>${free} mm of free cells ahead · blocked by ${by}</span>`;
      botText.current.dataset.state = plan.state;
    }
    const sig = `${engine.view.frameId}|${engine.store.length}|${engine.scenario.id}`;
    if (sig === stamp.current) return;
    stamp.current = sig;
    // Robot path so far, from the recorded frames (one point per frame, thinned to the buffer size).
    const frames = engine.store.range(0, engine.view.frameId);
    const stride = Math.max(1, Math.ceil(frames.length / TRAIL_MAX));
    const arr = geom.getAttribute('position').array as Float32Array;
    let n = 0;
    for (let f = 0; f < frames.length && n < TRAIL_MAX; f += stride) {
      arr[n * 3] = frames[f].robot.rootX ?? 0; arr[n * 3 + 1] = TILE_Y + 14; arr[n * 3 + 2] = 0;
      n++;
    }
    geom.setDrawRange(0, n);
    geom.getAttribute('position').needsUpdate = true;
  });

  return (
    <group>
      {/* @ts-expect-error -- R3F <line> maps to THREE.Line (not the SVG element) */}
      <line ref={line} geometry={geom} frustumCulled={false} raycast={noRaycast} renderOrder={4}>
        <lineBasicMaterial color="#FFFFFF" transparent opacity={0.9} depthTest={false} />
      </line>
      <group ref={zone}><Html center className="plan-label zone" zIndexRange={[18, 0]}><div ref={zoneText} data-testid="label-keepout" /></Html></group>
      <group ref={bot}><Html center className="plan-label" zIndexRange={[18, 0]}><div ref={botText} data-testid="label-robot" /></Html></group>
    </group>
  );
}

/** Soft contact shadows on the scanned floor (the scan itself is unlit, so it cannot receive them). */
function ShadowCatcher() {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={14} receiveShadow raycast={noRaycast} renderOrder={2}>
      <planeGeometry args={[9000, 7000]} />
      <shadowMaterial transparent opacity={0.4} depthWrite={false} />
    </mesh>
  );
}

export function RoomScan() {
  return (
    <>
      <Suspense fallback={null}><ScanMesh /></Suspense>
      <RoomAir />
      <PlanTiles />
      <PlanOverlay />
      <ShadowCatcher />
    </>
  );
}

useGLTF.preload(ROOM_URL);
