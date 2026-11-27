# PROJECT: SPAXEL
## Build a Premium Interactive Investor Demonstration

You are acting as a world-class creative technologist, senior 3D interaction designer, spatial computing engineer, robotics visualization specialist, and product experience architect.

Your task is to build SPAXEL: an interactive, browser-based spatial computing demonstration that introduces a new way of representing physical space through adaptive, millimetre-defined cubic spatial cells called SPAXELS.

This is not a conventional dashboard, landing page, product website, or static 3D animation.

Build a polished, immersive, interactive investor demonstration that allows someone to understand the SPAXEL concept by directly interacting with a human hand, a humanoid robot, and the spatial field between them.

The experience should feel like a sophisticated robotics research platform backed by credible engineering.

---

# 1. PRODUCT DEFINITION

Product name: SPAXEL

Full name: Spatiotemporal Spatial Interaction Engine.

Core concept:

A spaxel is a cubic unit of physical space, defined in real millimetres.

A three-dimensional environment is divided into spatial cells. Each cell represents a physical volume that can be:

- Empty.
- Occupied.
- Partially occupied or uncertain.
- Associated with a specific entity.
- Tracked over time.

Unlike a conventional static 3D model, SPAXEL represents how spatial occupancy changes as humans and robots move.

Its central representation is:

S(i, j, k, t)

Where:
- i, j, k are spatial grid indices.
- t is the timestamp.
- S represents the spatial state of a cell.

Core proposition:

"Turn physical space into measurable, addressable, time-aware spatial data."

The demonstration must communicate that SPAXEL can represent:
1. Where an object exists.
2. Which spatial cells it occupies.
3. How it moves through space.
4. Which cells it occupies at a particular timestamp.
5. How close it is to another object.
6. How spatial information can eventually be shared with robotic systems.

Do not claim that SPAXEL has been deployed on real robots or validated in real-world environments. This is a simulated technology demonstration.

---

# 2. PRIMARY INVESTOR EXPERIENCE

The entire experience must be understandable without technical explanations.

A visitor should understand the concept within 30 seconds and be able to explore it in approximately 2–3 minutes.

The primary demonstration:

A human stands in front of a humanoid robot.

A human index finger begins approximately 200 mm away from the robot.

The user starts the simulation.

The finger gradually moves toward the humanoid.

As it moves:
- Its geometry becomes a spatial representation.
- The surrounding environment is discretized into cubes.
- The grid becomes progressively finer.
- Occupied cells change as the finger moves.
- The nearest robot surface distance updates.
- The selected spaxel coordinates change.
- Timestamped events are recorded.

The simulation reaches:
- 200 mm: separated.
- 100 mm: approaching.
- 50 mm: interaction region.
- 20 mm: near robot.
- 10 mm: critical proximity.
- 0 mm: geometric contact candidate.

At every stage, the visitor can inspect the actual spatial coordinates and occupied cells.

After reaching the robot, the finger retracts.

The system then replays the entire movement using its temporal spaxel history.

This complete sequence is the central investor demonstration.

---

# 3. ART DIRECTION

Create an exceptionally polished scientific visualization environment.

Visual references:
- Advanced robotics research laboratories.
- Premium scientific visualization software.
- Spatial computing interfaces.
- Cinematic digital twins.
- High-end engineering simulation software.
- Sophisticated dark-mode technical environments.

Avoid:
- Generic SaaS dashboards.
- Typical admin templates.
- Excessive cards.
- Cartoon robotics.
- Game-like neon interfaces.
- Random glowing particles.
- Decorative graphics without functional meaning.
- Excessive text.

Visual palette:

Background:
Near-black navy: #080D16

Secondary surface:
#111B2A

Panel surface:
#152235

Primary cyan:
#48D9F2

Secondary blue:
#5489FF

Fine-resolution highlight:
#A8E8FF

Occupied cells:
Cool cyan and blue.

Human geometry:
Neutral warm-white / muted ivory.

Robot geometry:
Graphite metallic / brushed titanium.

Free space:
Subtle dark transparent grid.

Proximity warning:
Amber.

Contact candidate:
Red-orange.

Typography:
Use a refined modern technical sans-serif.
Use clear numerical typography for coordinates, distance, and timestamps.

The interface should feel expensive, precise, minimal, and engineering-driven.

Use restrained animations, realistic lighting, ambient occlusion where feasible, and subtle depth.

Avoid overwhelming the user with visual effects.

---

# 4. APPLICATION STRUCTURE

Build the experience as one immersive interactive application.

Create the following primary sections:

A. INTRODUCTION
B. SPATIAL ENVIRONMENT
C. GEOMETRY TO SPAXELS
D. TEMPORAL MOVEMENT
E. SPATIAL INSPECTOR
F. SIMULATION HISTORY

Navigation should be minimal.

The main experience should remain centered on the 3D environment.

Do not create a conventional multipage website.

---

# 5. INTRODUCTION SCREEN

Create an immersive opening screen.

Headline:

"Space, made addressable."

Supporting text:

"SPAXEL transforms physical space into adaptive, measurable, time-aware spatial cells."

Secondary statement:

"Every movement occupies space. Every space has coordinates. Every interaction has time."

Display:
- Human silhouette.
- Humanoid silhouette.
- A subtle cubic spatial grid connecting them.
- A highlighted individual cube.
- Small coordinate annotations.

The opening animation should show:
1. A continuous 3D environment.
2. A spatial grid gradually appearing.
3. A selected cube being highlighted.
4. The camera zooming toward the selected cube.
5. Its coordinates and dimensions appearing.

CTA:

"Explore Spatial Computing"

Clicking the CTA transitions into the interactive environment.

Keep the introduction short.

---

# 6. MAIN 3D SPATIAL ENVIRONMENT

This is the most important part of the entire application.

Create a large, immersive 3D viewport.

Scene composition:

LEFT:
A human standing naturally.

RIGHT:
A humanoid robot standing upright.

CENTER:
An open physical space separating both entities.

GROUND:
A subtle millimetre-based coordinate grid.

WORLD:
A visible XYZ axis system with a fixed origin.

Show a transparent 3D spatial field surrounding the entities.

Both the human and robot must have realistic, recognizable proportions.

The human must have an articulated hand with five fingers.

The humanoid must have recognizable arms, torso, head, legs, and forearms.

Use actual 3D models or procedurally generated geometry.

Do not use flat illustrations or static background pictures in place of the interactive 3D scene.

Required camera controls:
- Orbit.
- Pan.
- Zoom.
- Focus selected entity.
- Reset camera.
- Front view.
- Side view.
- Top view.

Add subtle XYZ axis labels.

Display physical measurements in millimetres.

---

# 7. SPAXEL VISUALIZATION ENGINE

Represent the surrounding space as cubic cells.

Support three adaptive resolutions:

LEVEL 0:
50 mm cells.

LEVEL 1:
10 mm cells.

LEVEL 2:
2 mm cells.

The resolution must be adjustable.

Create a visually clear distinction between:
- Empty cells.
- Occupied cells.
- Selected cells.
- Human-occupied cells.
- Robot-occupied cells.
- Recently entered cells.
- Recently exited cells.

The grid must be spatially consistent.

A spaxel must represent a real physical cube with dimensions defined in millimetres.

When selecting a cube, show:

Spaxel ID.
Grid level.
Resolution.
Integer index i, j, k.
World coordinate X, Y, Z.
Occupancy.
Associated entity.
Timestamp.

Example inspector:

SPAXEL
Level: 2

RESOLUTION
2 mm

GRID INDEX
i: 120
j: 45
k: 80

WORLD POSITION
X: 241 mm
Y: 90 mm
Z: 161 mm

STATE
Occupied

ENTITY
Human index finger

TIME
00:03.600

These are illustrative values. Generate actual values from the simulation rather than displaying static examples.

IMPORTANT:

Use sparse spatial storage.

Never generate every possible cube in the entire environment.

Only render relevant spatial cells.

Use instanced rendering or merged geometry rather than creating an independent 3D mesh for every cube.

---

# 8. ADAPTIVE RESOLUTION

The spatial grid must become finer as the user zooms into a region of interest or when a hand approaches the robot.

Initial rules:

More than 200 mm:
50 mm resolution.

Within 200 mm:
10 mm resolution.

Within 30 mm:
2 mm resolution.

When the user selects the fingertip:
Allow 2 mm resolution regardless of distance.

Show visible transitions between the levels.

Implement parent-child spatial relationships.

A 50 mm parent cell contains 125 cells of 10 mm.

A 10 mm cell contains 125 cells of 2 mm.

Avoid duplicate occupancy between active parent and child representations.

Grid refinement should have hysteresis to prevent visual flickering.

The user must be able to switch manually between:
- Coarse.
- Medium.
- Fine.
- Adaptive.

Zooming must not change the world coordinate origin.

---

# 9. GEOMETRY-TO-SPAXEL CONVERSION

Create a dedicated interaction called:

"Convert Geometry to Spaxels"

When triggered:

1. Highlight the selected human hand.
2. Show its continuous 3D geometry.
3. Start a smooth camera zoom toward the hand.
4. Display a wireframe or mesh representation.
5. Gradually introduce the cubic spatial grid.
6. Convert the visible hand geometry into occupied cells.
7. Highlight the occupied cells.
8. Fade out unnecessary mesh details.
9. Display the selected fingertip cell.
10. Reveal its coordinates.

The transition should be cinematic but technically meaningful.

Include a comparison mode:

LEFT:
Original continuous geometry.

RIGHT:
Discretized spaxel representation.

Allow the user to adjust resolution and observe how the representation changes.

The user should understand that the original geometry and the spaxel representation describe the same physical object at different levels of representation.

Do not simply apply a cube texture to the mesh. Generate an actual cell representation.

---

# 10. HUMAN HAND SIMULATION

Create a functional simulated human hand.

Required body parts:
- Palm.
- Thumb.
- Index finger.
- Middle finger.
- Ring finger.
- Little finger.

Allow individual finger selection.

The main scenario focuses on the index finger.

Provide three ways to move the finger:

1. Automatic approach animation.
2. Interactive position controls.
3. Manual 3D drag interaction.

The finger must be articulated and connected to the hand.

The user must be able to move the fingertip through X, Y and Z.

Use smooth interpolation.

Create a trajectory path showing previous positions.

The fingertip's current position must always be available in world millimetres.

The system must calculate actual occupied cells from the simulated finger geometry.

Do not animate only a coordinate marker while leaving the geometry stationary.

---

# 11. HUMAN-ROBOT PROXIMITY SIMULATION

Create a dedicated interaction scenario.

Initial state:
Human hand is 200 mm away from the robot's forearm.

The index finger begins moving toward the robot.

The following events must be visible:

200 mm:
Separated.

100 mm:
Approaching.

50 mm:
Entering interaction region.

20 mm:
Near robot.

10 mm:
Critical proximity.

0 mm:
Geometric contact candidate.

Display:
- Distance measurement line.
- Closest point on finger.
- Closest point on robot.
- Current distance.
- Distance history.
- Proximity state.

Use continuous geometry calculations for the actual distance.

Do not estimate physical distance using spaxel cell centres.

The user should be able to pause at any proximity state and inspect the spatial field.

At zero distance, show a geometric contact candidate. Do not claim that this proves physical contact.

---

# 12. SPATIOTEMPORAL REPRESENTATION

This is a defining feature.

Represent spatial occupancy through time:

S(i, j, k, t)

Record:
- Spaxel index.
- Resolution.
- World coordinates.
- Entity identity.
- Occupancy.
- Timestamp.
- Velocity.
- Robot distance.
- Event type.

Track these transitions:

ENTERED:
An entity begins occupying a cell.

OCCUPIED:
An entity continues occupying a cell.

EXITED:
An entity leaves a cell.

Highlight newly occupied cells briefly.

When the finger exits a cell, fade the cell's previous occupancy.

Keep a visual history of the finger's path.

Display a timeline that allows the user to scrub backward and forward.

At every timeline position, reconstruct:
- Hand pose.
- Robot pose.
- Occupied cells.
- Selected cell.
- Spatial coordinates.
- Distance.
- Interaction state.

Use simulation time, not wall-clock time, so replay is deterministic.

---

# 13. SPATIAL INSPECTOR

Create a technical inspector panel.

It must update when the user selects:
- A human.
- A hand.
- A finger.
- A robot link.
- A spaxel.

Inspector fields:

ENTITY INFORMATION:
Entity ID.
Entity name.
Entity type.

SPATIAL INFORMATION:
X.
Y.
Z.
Grid level.
Resolution.
i.
j.
k.

OCCUPANCY:
Free / Occupied / Unknown.
Occupancy confidence.
Entity association.

TEMPORAL INFORMATION:
Current timestamp.
Frame ID.
Previous cell.
Next cell.
Entry time.
Exit time.

PROXIMITY:
Nearest robot surface distance.
Closest robot point.
Closest human point.

Use precise numerical formatting.

All displayed values must be generated from real application state.

---

# 14. TEMPORAL TIMELINE

Create a horizontal timeline below the 3D viewport.

Include:
- Play.
- Pause.
- Restart.
- Playback speed.
- Scrubber.
- Event markers.
- Current timestamp.
- Total simulation duration.

Display event markers for:
- Hand movement start.
- 50 mm interaction region.
- 20 mm proximity.
- 10 mm proximity.
- Contact candidate.
- Retraction.

Allow selecting event markers to jump to the corresponding frame.

Replay must reconstruct the historical state, not merely animate a generic hand again.

---

# 15. SIMULATION SCENARIOS

Implement four working scenarios.

SCENARIO 1: STATIC OCCUPANCY

The hand remains stationary.

The user can inspect occupied cells and grid coordinates.

SCENARIO 2: FINGER MOVEMENT

The index finger extends and retracts.

The user sees cell occupancy transitions.

SCENARIO 3: HUMAN-ROBOT APPROACH

The finger moves toward the robot from 200 mm to 0 mm and then retracts.

This is the main investor scenario.

SCENARIO 4: THREE-DIMENSIONAL TRAJECTORY

The finger follows a curved trajectory involving X, Y and Z movement.

Display the complete path and spaxel history.

Each scenario must have a clear start, pause, restart, and replay action.

---

# 16. TECHNICAL IMPLEMENTATION

Preferred stack:

Frontend:
React + TypeScript + Vite.

3D:
Three.js + React Three Fiber + Drei.

State:
Zustand.

Validation:
Zod.

Math:
Three.js Vector3, Matrix4, Quaternion.

Spatial engine:
TypeScript modules.

Storage:
IndexedDB for optional saved sessions.

Testing:
Vitest and Playwright.

Build the first version as a browser-only application.

Do not add unnecessary backend infrastructure.

Required implementation modules:

scene/
simulation/
spatial/
geometry/
grid/
occupancy/
temporal/
interaction/
visualization/
inspector/
state/

Maintain a strict separation between spatial computation and visual rendering.

The spaxel engine must work independently of React.

Use requestAnimationFrame for the rendering loop.

Avoid triggering React re-renders at every simulation frame.

Use sparse data structures.

Use instanced meshes for cell visualization.

---

# 17. DATA INTEGRITY

Implement the following data structures.

Spaxel:

{
  id,
  level,
  resolutionMm,
  index: { i, j, k },
  centerMm: { x, y, z },
  occupancy,
  state,
  entityIds,
  parentId,
  childIds
}

Spatial observation:

{
  timestampNs,
  frameId,
  entityId,
  spaxelId,
  index,
  worldPositionMm,
  occupancy,
  velocityMmPerSec,
  robotDistanceMm,
  event
}

Spatial event:

{
  eventId,
  type,
  entityId,
  timestampNs,
  distanceMm,
  spaxelIndex
}

Use actual values from the simulation.

Do not populate the inspector with fabricated hardcoded values.

Use one consistent world coordinate system.

All physical spatial dimensions must be expressed in millimetres.

---

# 18. PERFORMANCE REQUIREMENTS

Target:
60 FPS on a reasonably modern desktop browser.

Use:
- Sparse cell storage.
- InstancedMesh.
- Geometry caching.
- Incremental occupancy updates.
- Spatial hashing.
- Frustum culling.
- Level of detail.
- Independent simulation and render loops.

Do not allocate a dense billion-cell grid.

Only refine and render the required regions.

Prioritize a smooth, visually impressive investor experience without compromising spatial correctness.

---

# 19. INVESTOR PRESENTATION MODE

Create a special guided demonstration mode.

It should automatically guide the visitor through the product.

The guided sequence:

CHAPTER 1:
"Space is continuous."

Show the human and humanoid in a continuous 3D environment.

CHAPTER 2:
"Space becomes addressable."

Convert the environment into cubic spaxels.

CHAPTER 3:
"Resolution adapts to interaction."

Zoom toward the fingertip and refine the grid.

CHAPTER 4:
"Movement becomes spatial data."

Animate the finger moving through cells.

CHAPTER 5:
"Every cell has a history."

Display timestamps, occupancy transitions and trajectory.

CHAPTER 6:
"Spatial information becomes actionable."

Show the robot proximity data and a conceptual robot communication payload.

Finish with:

"SPAXEL — A measurable representation of shared physical space."

The presentation must be automatic but allow the visitor to interrupt and explore manually.

Use concise text overlays.

Do not make the investor read technical documentation during the presentation.

---

# 20. FINAL VISUAL EXPERIENCE

The finished application should resemble a sophisticated scientific spatial computing product.

Priorities in order:

1. Real, functional 3D environment.
2. Convincing human and humanoid geometry.
3. Actual geometry-to-spaxel conversion.
4. Adaptive grid refinement.
5. Smooth hand movement.
6. Accurate distance calculations.
7. Live coordinate inspection.
8. Temporal recording and replay.
9. Premium visual design.
10. Guided investor experience.

Every interactive element must perform its advertised function.

No fake buttons.

No static coordinate values presented as live data.

No decorative grid pretending to be a functional spatial engine.

No claims of real-world robotic deployment.

---

# 21. IMPLEMENTATION INSTRUCTIONS

Work incrementally.

First inspect the available environment and establish the project structure.

Then implement:

MILESTONE 1:
3D scene and entity models.

MILESTONE 2:
Coordinate system and basic spaxel grid.

MILESTONE 3:
Adaptive hierarchical spatial representation.

MILESTONE 4:
Geometry voxelization.

MILESTONE 5:
Articulated human hand and finger animation.

MILESTONE 6:
Distance and proximity calculations.

MILESTONE 7:
Temporal events and replay.

MILESTONE 8:
Investor interface and guided presentation.

MILESTONE 9:
Performance optimization and validation.

Do not skip the spatial computation to focus on visual polish.

Do not build all the interface panels with mock data.

First make the core simulation functional. Then integrate the interface.

After each milestone:
- Run the application.
- Test the interactions.
- Validate coordinates.
- Check the console for errors.
- Fix regressions.
- Preserve working features.

If an asset is unavailable, generate a suitable procedural model rather than using a static screenshot.

Do not stop after producing a landing page or visual mockup.

The final deliverable must be a functioning interactive SPAXEL spatial computing demonstration.

END OF SPECIFICATION.