# SPAXEL — Spatiotemporal Spatial Interaction Engine (investor demo)

A browser-only, interactive simulation of adaptive, millimetre-defined cubic spatial cells (**spaxels**).
A human holds an index finger out at shoulder height; a humanoid robot walks up from 1.5 m away until its chest reaches a geometric contact candidate with the fingertip, then steps back.
The space around them is voxelized hierarchically (50 / 10 / 2 mm), every frame is recorded as S(i, j, k, t),
and the movement is replayed from that history.

> Simulated technology demonstration. Nothing here has been deployed or validated on physical robots.

## The story the demo tells

1. **A real place.** The backdrop is a photogrammetry scan of a real room, shown as it was captured.
2. **Made addressable.** The scan's surfaces are converted once into 50 mm spaxels (about 74,000 cells): floor, walls and furniture.
3. **Shared with a person.** The cells a person occupies, grown by a 150 mm margin, are off-limits (red on the floor).
4. **The robot plans from the cells.** Each frame it slides its own cells forward along its lane until one lands on a blocked cell. Its speed follows that free distance: it slows, holds at the margin, advances when the hand pulls back and backs away when the hand reaches toward it (`src/simulation/sharedSpace.ts`).
5. **A deliberate touch.** With its body holding still, the robot raises its left arm and brings one digit to the person's fingertip. The digit travels along the line of the finger, so the gap between the two tips follows the script exactly: 100, 50, 20, 10, then 0 mm (a geometric contact candidate), with cells refining to 2 mm at the fingertips. The reaching arm is left out of the walking plan.
6. **Every cell remembers.** The 25-second run is recorded and can be scrubbed or replayed.

This is the default scenario ("Shared space"). The scripted "Human–robot approach" with exact distance thresholds is still available under Advanced.

### Room scan credit

"Blue Room (Le Salon Bleu), Musée de la Chasse et de la Nature, Paris" by mauricesvay, licensed CC BY 4.0, https://doi.org/10.5281/zenodo.10288364 (originally published on Sketchfab). The file is bundled at `public/room/blue-room.glb`, so the demo needs no network connection. The credit is also shown in the app footer; keep it if you present or share the demo.

## Run

```bash
npm install
npm run dev          # http://localhost:5173
npm run build && npm run preview
```

## Test

```bash
npm test             # Vitest unit tests (engine, geometry, temporal, inspector, sessions)
npm run coverage     # coverage of the engine modules
npm run e2e          # Playwright against the production build
# If Playwright's bundled browser is missing, point it at an installed Chromium:
PW_CHROMIUM_PATH=~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome npm run e2e
```

## What is real (no mock data)

| Feature | Implementation |
| --- | --- |
| Geometry | Human and robot are built from analytic primitives (capsules, rounded boxes). The **same primitives** are rendered, voxelized and used for distance. |
| Hand | Palm plus 5 fingers × 3 phalanges, joint curls, analytic 2-bone arm IK (`src/simulation/human.ts`). |
| Spaxel grid | Origin-aligned hierarchy; one 50 mm parent holds 125 cells of 10 mm, and one 10 mm cell holds 125 cells of 2 mm. Packed integer keys and a sparse `Map` (`src/grid`). |
| Voxelization | SDF-conservative test (`sdf(centre) ≤ half-diagonal`), cached per part pose. Only boundary cells inside refinement regions are subdivided. Refined parents are replaced by their children, so occupancy is never duplicated (`src/occupancy`). |
| Resolution | Coarse mode is 50 mm everywhere. Every other mode resolves the surface of **both whole bodies at 10 mm** (about 150,000 cells). Adaptive adds 2 mm cells when the hand is within 30 mm of the robot (released past 40 mm) or when the fingertip is selected; Fine forces 2 mm at the fingertip and contact zone. |
| Zoom precision | Cells refine on the surface under the cursor (or the nearest surface to it), on any part of either body, in every mode except Coarse: 10 mm (<1100 mm away) → 2 mm (<400) → **0.4 mm** (<110) → **0.08 mm** (<30) → **0.016 mm / 16 µm** (<8). The *Tip ×1000* button zooms onto the fingertip. Only surface cells subdivide. |
| Air filter | Each boundary cell stores its **material fill**: the exact cube-plane volume using the locally linearised surface. In a test, the summed fill of a voxelized capsule matches its true volume to within 1%. The HUD slider hides cells below a chosen fill. |
| Distance | Continuous closest points: segment–segment for capsules, convex golden-section search for capsule–box, alternating projections for box–box. Never computed from cell centres. |
| Proximity events | Separated → 100 → 50 → 20 → 10 → contact candidate. The approach solver places every threshold on an exact frame (e.g. 20 mm at 6.000 s). |
| Temporal store | Per-frame pose inputs, proximity, adaptive latch and regions. Occupancy is stored as keyframes every 30 frames plus ENTERED / OCCUPIED / EXITED diffs. Scrubbing and replay reconstruct from this store; a unit test checks that reconstruction matches a fresh computation. |
| Simulation time | Fixed 60 Hz steps in integer nanoseconds, independent of wall clock, so replay is deterministic. |
| Inspector / HUD / payload | Every value is computed from the engine's current view (`src/inspector/inspect.ts`). The robot payload is labelled conceptual. |
| Sessions | Optional save/load of recordings in IndexedDB, validated with Zod and re-run through the deterministic pipeline. |

## Using the demo

- **Intro**: click *Explore Spatial Computing*.
- **Scenarios** (toolbar): 1 Static occupancy · 2 Finger movement · 3 Human–robot approach (the main one; it auto-replays from history) · 4 3D trajectory · 5 Shared space · 6 Robot follows hand (the fingertip position is sent to the robot, whose digit traces the same path 10 mm away).
- **Move the finger**: drag the ring at the fingertip, or open *Fingertip control* for X/Y/Z sliders and ±1/±10 mm nudges. Movement is recorded as a manual session and stops at the robot surface.
- **Inspect**: click any cell, body part or robot link. Double-click focuses the camera, and Alt-click selects a single phalanx.
- **Timeline**: play/pause, restart, replay, speed, scrub, and event markers that jump to frames.
- **Convert geometry to spaxels**: cinematic, step-by-step discretization of the hand. *Compare* shows continuous geometry and spaxels side by side.
- **Present**: a 6-chapter guided demo. Click, scroll or press any key to take over.

## Architecture

```
src/spatial      types, units (mm, ns)
src/grid         hierarchy maths, adaptive policy + hysteresis
src/geometry     primitives, SDFs, continuous distance
src/occupancy    voxelizer, hierarchical occupancy engine
src/simulation   human/robot models, scenarios, approach solver, engine (loop + recorder)
src/temporal     temporal store, proximity state machine, observations, sessions
src/scene        canvas, lighting, grid/axes, camera rig
src/visualization instanced cell layer (custom shader), body meshes, overlays, fx, sequencer
src/inspector    inspector data + panel
src/ui           toolbar, timeline, panels, intro/presentation, sequences
```

The engine (`spatial` … `temporal`) has no React dependency. The render loop reads the engine directly, and HUD values are written to the DOM without per-frame React re-renders. All cells are drawn with one `InstancedMesh`.

## Performance notes

Simulation cost is about 5.5 ms per frame on average in V8 over the full approach scenario (peak about 9 ms). While the robot walks, its cells are 50 mm except within 85 mm of the closest point once the hand is within 200 mm; when it stands still its whole body returns to 10 mm.
The occupancy engine is incremental: it keeps its cells between frames and re-resolves only the 50 mm blocks whose parts moved or whose refinement regions changed.

## How cells are generated and drawn

- A cell is occupied only if material actually enters the cube (measured fill above 0.2%). The looser half-diagonal test is used only to decide where to subdivide.
- Each cell carries a fast fill estimate. For the air filter, inspector and payload, fill at the 50 mm and 10 mm levels is measured on demand on 5³ and 3³ sub-cubes, so it stays accurate where a cell is as large as a finger.
- **Spaxels** view draws solid, lit cubes with depth. **Splats** draws every cell as an overlapping lit sphere, so the fine cells read as a continuous surface (inspired by splat-based world rendering). **Hybrid** draws cell outlines over the opaque geometry. **Geometry** hides cells.
- Human cells and meshes are coloured by surface (skin, shirt, trousers, shoes, hair); robot cells are blue, or grey in the Splats view.
