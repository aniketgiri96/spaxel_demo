/** Visual palette from the art direction. */
export const PALETTE = {
  background: '#000000',
  surface: '#0A0A0A',
  panel: '#0C0C0C',
  /** The single accent colour (historical key name). */
  cyan: '#B6F23A',
  /** Robot cells: neutral steel, so the accent stays the only strong colour. */
  blue: '#8A93A0',
  fine: '#F2F2F2',
  ivory: '#E9E2D4',
  graphite: '#3B424C',
  titanium: '#8D949C',
  amber: '#FFB547',
  contact: '#FF5A36',
  free: '#3A3A3A',
  axisX: '#D97B66',
  axisY: '#86C79A',
  axisZ: '#6E95F5',
  /** Near-white used for the probe needle and the timeline playhead. */
  ink: '#FFFFFF',
  /** Glow under the cursor and the flash of newly entered cells. */
  highlighter: '#F4FFD6',
} as const;

/** Human surface colours (shared by the meshes and the spaxels so a voxelized person still reads as a person). */
export const SURFACE_COLOR = {
  skin: '#C89A7B',
  shirt: '#E6DFD0',
  trousers: '#3B4759',
  shoe: '#1C222C',
  hair: '#2B211B',
  eye: '#161A20',
} as const;
