import type CameraControlsImpl from 'camera-controls';
import type { Vec3 } from '../spatial/types';
import { engine } from '../state/engineRef';
import { selectionFocus } from '../inspector/inspect';

/** Imperative camera commands shared by UI, sequences and the scene. */
let controls: CameraControlsImpl | null = null;

export function registerControls(c: CameraControlsImpl | null): void {
  controls = c;
}

export function getControls(): CameraControlsImpl | null {
  return controls;
}

export type CameraPreset = 'reset' | 'front' | 'side' | 'top';

const TARGET_DEFAULT: Vec3 = { x: -40, y: 1050, z: 40 };

export function setView(preset: CameraPreset, smooth = true): void {
  if (!controls) return;
  const t = TARGET_DEFAULT;
  switch (preset) {
    case 'reset':
      // Wide enough to see the robot walk in from 1.5 m away.
      // Looks down at the scene so the floor plan (keep-out zone, free cells, robot path) is in view above the timeline.
      void controls.setLookAt(780, 2780, 2990, 350, 800, 0, smooth);
      break;
    case 'front':
      void controls.setLookAt(t.x, 1150, 3300, t.x, 1000, 0, smooth);
      break;
    case 'side':
      void controls.setLookAt(3300, 1180, 0, 0, 1050, 40, smooth);
      break;
    case 'top':
      void controls.setLookAt(-10, 4300, 60, -10, 900, 50, smooth);
      break;
  }
}

export function lookAtPoint(target: Vec3, distanceMm: number, dir: Vec3 = { x: -0.35, y: 0.32, z: 0.88 }, smooth = true): void {
  if (!controls) return;
  const l = Math.hypot(dir.x, dir.y, dir.z);
  void controls.setLookAt(
    target.x + (dir.x / l) * distanceMm, target.y + (dir.y / l) * distanceMm, target.z + (dir.z / l) * distanceMm,
    target.x, target.y, target.z, smooth,
  );
}

/** Zooms onto the fingertip surface point close enough for the finest (16 µm) zoom level. */
export function precisionZoom(): void {
  const v = engine.view.human;
  lookAtPoint(v.fingertip, 5, { x: 0.15, y: 0.4, z: 0.9 });
}

/** Focuses the camera on the current selection. */
export function focusSelection(): void {
  const f = selectionFocus(engine);
  lookAtPoint(f.point, f.distance);
}
