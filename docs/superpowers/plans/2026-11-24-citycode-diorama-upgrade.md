# CityCode Diorama Visual Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade CityCode’s existing procedural React Three Fiber town into a richer, more readable crafted diorama without changing repository layout semantics, compare meanings, or frame-loop architecture.

**Architecture:** Work only in the 3D scene, its viewport controls, the pure city theme/detail helpers, and their tests. `CityScene` keeps its public `{ layout, changeSet }` props, deterministic treemap/street networks remain unchanged, repeated geometry stays instanced/merged, and all continuous animation remains outside React state.

**Tech Stack:** Next.js 16.3.5 · React 19.2.8 · TypeScript 5 · Three 0.186 · @react-three/fiber 9.8 · @react-three/drei 10.7 · Zustand 5 · Vitest 5 · pnpm 10.33.2 · Windows/PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-24-citycode-cohesive-workbench-design.md` (read §§1–3, 7, 9–11). This plan is independently executable; it does not require the workbench/analysis plan.

## Global Constraints

- The audited baseline is 412 passing tests in 35 files, clean lint, and a passing production build. Do not delete a failing test; update an assertion only when this plan intentionally changes that behavior.
- Preserve `CityScene({ layout, changeSet })`; the application shell continues to use it unchanged.
- Never modify `lib/city/layout.ts`, `lib/city/streets.ts`, `lib/city/streetGraph.ts`, `lib/city/blockInsets.ts`, or `lib/city/paths.ts`; their geometry and tests are existing contracts reused here.
- Height means LOC, footprint has its existing function-count relationship, position means folder structure, and building positions never shift for emphasis.
- Preserve every existing key/value in `COMPARE_ACCENTS`, `GROUND_COLORS`, `BUILDING_COLORS`, `TREE_COLORS`, `SIM_COLORS`, and `FLOW_COLORS`. Add keys only. Dependency routes use `GROUND_COLORS.routeAccent`; they never reuse a compare status color.
- No `Math.random`, timestamps, locale-sensitive sorting, network models/textures, or new runtime dependencies. Use stable path/corridor hashes and plain `<` ordering.
- No per-frame React state updates. Mutate instanced matrices/material uniforms through refs, as `Simulation.tsx` already does. Dispose created geometries/materials/textures.
- Respect `prefers-reduced-motion`; keep static selection/status/source information visible when animation stops.
- No `as any`, `@ts-ignore`, `@ts-expect-error`, empty catch blocks, or swallowing render errors.
- Write each file immediately after designing it; do not hold a multi-file implementation in reasoning. Keep files below 500 lines and functions below 60 lines unless extracting an existing verbatim block temporarily.
- Do not run git mutations unless the owner explicitly approves that checkpoint. Commit commands below are proposals, not blanket authorization.

## Review Focus

1. **A building with zero/very small dimensions:** bounds and detail placements must remain finite and must not invert; pin in `architecturalDetails` tests (Task 2).
2. **Selected file with no import edges or an unserved off-street building:** no route or crash; dependency routes render empty and retain static street geometry (Task 3).
3. **A city of exactly 400, 401, 900, and 901 buildings:** full/reduced/minimal detail transitions are deterministic and preserve interaction (Tasks 1 and 6).
4. **Night/rain with simulation disabled:** lighting, windows, wet ground, and weather still transition because atmosphere has its own easing loop (Task 5).
5. **Repeated mount/unmount or repo switch during animated weather:** no stale refs, retained GPU resources, or old-repository labels (Tasks 5–6).

## Current Architecture and Exact Scene Contracts

`app/page.tsx` dynamically renders `CityScene`. `CityScene` derives `layoutBounds`, `derivePathNetwork(layout)`, and `deriveStreetNetwork(layout)` once per layout, then renders `Environment`, `DioramaBase`, `Districts`, `Roads`, `Buildings`, `Simulation`, optional `ChangeOverlays`, `FlowOverlay`, and `CameraRig`.

- `Buildings.tsx` currently has three hash-selected wall variants, gable/hip/flat roofs, shader windows, chimneys/solar/awnings, LOD cutoffs 400/900, direct raycast selection, and an opaque selected box.
- `Roads.tsx` currently merges tarmac/curbs/markings/crosswalks and additionally computes a broad `routeAccent` strip over every corridor touched by any import route.
- `Environment.tsx` owns ground material/texturing; `DioramaBase.tsx` owns the plywood slab; `Districts.tsx` owns block surfaces/labels.
- `Simulation.tsx` owns trees, pedestrians, vehicles, and easing of module-level environment uniforms. Its `simEnabled === false` early return means it cannot be the only atmosphere clock.
- `ChangeOverlays.tsx` and `FlowOverlay.tsx` already implement construction, rubble, rename, blast, and guided-flow metaphors. Keep their data semantics.
- `lib/store.ts` owns selection/camera and environment preferences. Add only the connection preference defined below.

## Files You WILL Edit (and Only These)

| File | Current responsibility | Exact planned change |
|---|---|---|
| `lib/store.ts` | Client selection, camera, compare, atmosphere | Add `ConnectionMode = "selected" \| "all" \| "off"`, `connectionMode` default `"selected"`, and `setConnectionMode(mode)`; do not change existing request/nonces or defaults. |
| `lib/city/theme.ts` | Shared scene palettes/uniform vocabulary | Add comments/optional scene-detail tokens only if needed; retain every pinned key/value. |
| `components/city/detailTier.ts` **create** | None | Pure `sceneDetailTier(count)` thresholds 400/900 and constants used by all new effects. |
| `components/city/CameraRig.tsx` **create** | None | Move the existing `CameraRig` implementation and required camera constants out of `CityScene` without behavior changes. |
| `components/city/sceneLighting.ts` **create** | None | Pure `lightingFor(env)` and `backdropFor(env)` derivations extracted/extended from `CityScene`. |
| `components/city/CityScene.tsx` | Scene composition, lighting, camera | Remove camera/lighting function bodies into focused components; remove Roads import-route props; add dependency/furniture/atmosphere layers with unchanged external props. |
| `components/city/buildingStyle.ts` | Pure architecture vocabulary/shader | Add bounded merged variant geometries and façade-detail derivations; preserve hashes, variant rules, roof rules, and window environment uniforms. |
| `components/city/Buildings.tsx` | Instanced walls/roofs/details/selection | Render added details through shared instancing; replace opaque selection cover with non-occluding indicator/hover label; keep raycast and rise animation. |
| `components/city/SelectionIndicator.tsx` **create** | None | Selected/hovered building outline, base ring, and compact `Html` filename label. |
| `components/city/roadGeometry.ts` **create** | None | Extract ribbon/road geometry generation; add pavement and intersection-safe markings; no import-route computation. |
| `components/city/Roads.tsx` | Street meshes and all-import accent | Remove all-import route accent and become a thin renderer for `buildRoadGeometrySet(streets)`. Public prop becomes `{ streets }`. |
| `components/city/dependencyRoutes.ts` **create** | None | Pure selected/all/off edge filtering and bounded route derivation using existing `routeAlongStreets`. |
| `components/city/DependencyRoutes.tsx` **create** | None | Directional selected/all dependency paths and arrowheads; static under reduced motion. |
| `components/city/sceneDetails.ts` **create** | None | Deterministic capped lamp/bench/planter placement with collision/corridor clearance checks. |
| `components/city/StreetFurniture.tsx` **create** | None | Instanced lamps, warm lamp heads, benches, and planters at full detail only. |
| `components/city/Atmosphere.tsx` **create** | None | Independent eased lighting/backdrop/weather and deterministic GPU rain, including when simulation is off. |
| `components/city/sceneEnv.ts` | Environment React context | Keep `EnvParams` contract; no restructure required unless re-exports reduce duplication. |
| `components/city/Environment.tsx` | Existing wet ground/material response | Read-only reference for atmosphere integration; do not change its ground sizing or texture generation. |
| `components/ui/ViewControls.tsx` | Reset/time/weather/labels | Add a three-option Connection routes group bound to `connectionMode`; preserve all existing labels/options and keyboard behavior. |
| `components/city/Legend.tsx` | City key | Change route copy to neutral streets and selection/all dependency routes; keep compare swatches from `compareAccent`. |
| `tests/detailTier.test.ts` **create** | None | Boundary and tier-count coverage. |
| `tests/buildingDetails.test.ts` **create** | None | Geometry bounds, deterministic detail batches, tiny-building safety. |
| `tests/dependencyRoutes.test.ts` **create** | None | Edge selection, direction, empty/off-street behavior, route bounds. |
| `tests/roadGeometry.test.ts` **create** | None | Finite geometry, no NaN, deterministic output, markings outside intersections. |
| `tests/sceneDetails.test.ts` **create** | None | Deterministic placement, caps, tarmac/building clearance. |
| `tests/store-sim.test.ts` | Store preference tests | Add connection default/setter/reset setup without changing prior assertions. |
| `tests/ui-restyle.test.ts` | UI control markup, StatsBar, street display | Update only the source assertion that currently requires `Roads` to contain `routeAccent`; add connection option markup assertions. Keep StatsBar tests intact. |
| `tests/theme.test.ts` | Palette validity/pinned colors | Keep all current expectations; append only if new tokens are added. |
| `tests/compareAccent.test.ts`, `tests/orbitMath.test.ts`, `tests/streets.test.ts`, `tests/roadRouting.test.ts`, `tests/sim-*.test.ts` | Existing contracts | Run unchanged. Do not edit unless a TypeScript-only import change is forced. |

### Explicit do-not-touch list

`app/page.tsx`, `app/globals.css`, every API route, `components/ui/CodePeek.tsx`, `DemoPlayer.tsx`, `FileTree.tsx`, `InspectPanel.tsx`, `ImportForm.tsx`, `CompareBar.tsx`, `GuidanceModal.tsx`, `lib/analysis/**`, `lib/source/**`, `lib/parser/**`, `lib/git/**`, `lib/diff/**`, `lib/snapshot/**`, `lib/llm/**`, `lib/guidance/**`, `lib/sim/**`, `lib/city/layout.ts`, `lib/city/streets.ts`, `lib/city/streetGraph.ts`, `lib/city/blockInsets.ts`, `lib/city/paths.ts`, user-deleted docs, and `docs/legacy/`.

---

### Task 1: Lock detail tiers, connection preference, and camera ownership

**Files:**
- Create: `components/city/detailTier.ts`, `components/city/CameraRig.tsx`, `tests/detailTier.test.ts`
- Modify: `lib/store.ts`, `components/city/CityScene.tsx:68-405`, `tests/store-sim.test.ts`

**Interfaces:**
- Produces: `type SceneDetailTier = "full" | "reduced" | "minimal"`; `sceneDetailTier(buildingCount: number): SceneDetailTier` returns full at 0–400, reduced at 401–900, minimal above 900.
- Produces: `type ConnectionMode = "selected" | "all" | "off"`; `useCityStore((s) => s.connectionMode)` and `setConnectionMode(mode)`.
- Preserves: `CameraRig({ buildings }: { buildings: Building[] })` and all existing camera/store request semantics.

- [ ] **Step 1: Write failing tests for exact thresholds and connection preference.** Assert 0/400 full, 401/900 reduced, 901/2000 minimal, and negative/non-finite counts normalize to full. Add store assertions for default `"selected"` and transitions to `"all"`, `"off"`, then back.
- [ ] **Step 2: Run the new tests and confirm RED.** Run `pnpm exec vitest run tests/detailTier.test.ts tests/store-sim.test.ts`; expected failures are missing `detailTier.ts` and missing store fields.
- [ ] **Step 3: Implement the pure tier module and additive store fields.** Do not derive quality from frame rate or device heuristics. Reset `connectionMode` in the test `beforeEach`; no existing state field changes meaning.
- [ ] **Step 4: Extract `CameraRig` verbatim.** Move its imports/constants (`ORBIT_DISTANCE`, animation/pan/orbit constants) to the new file. In `CityScene`, delete current lines 68–405 after moving them; keep a named `CameraRig` import. Do not alter `orbitMath.ts` or Canvas pointer callbacks.
- [ ] **Step 5: Run focused and camera tests.** Run `pnpm exec vitest run tests/detailTier.test.ts tests/store-sim.test.ts tests/orbitMath.test.ts tests/ui-restyle.test.ts`; expect PASS.
- [ ] **Step 6: Request owner approval for the checkpoint.** If approved, stage only the Task 1 files and use `git commit -m "refactor: isolate city camera and scene detail preferences"`.

### Task 2: Add deterministic architectural detail and non-occluding selection

**Files:**
- Create: `components/city/SelectionIndicator.tsx`, `tests/buildingDetails.test.ts`
- Modify: `components/city/buildingStyle.ts`, `components/city/Buildings.tsx`, `lib/city/theme.ts`

**Interfaces:**
- Produces: `interface DetailBox { x; y; z; w; h; d; color: string }` with all spatial values numbers; `deriveArchitecturalDetails(buildings: readonly Building[], foundationIds: ReadonlySet<string>): { chimneys; solar; awnings; entrances; balconies; cornices }`, each batch `DetailBox[]` in building order.
- Produces: `SelectionIndicator({ building, hovered, detailed }: { building: Building; hovered: boolean; detailed: boolean })`; height flattening for foundation remains the caller’s responsibility.
- Preserves: `variantFor`, `roofKindFor`, `roofRiseFor`, `roofColorFor`, `wallColorFor`, `hashCode`, `injectWindows`, `buildGableGeometry`, `buildHipGeometry`, and `buildSlabGeometry`.

- [ ] **Step 1: Write pure failing tests.** Pin normalized wall-geometry bounds to `yMin=0`, `yMax=1`, finite x/z within ±0.53; assert tower variant 2 has a real stepped upper volume, detail batches repeat byte-identically for the same file IDs, foundations receive no detail, and `w=d=h=0` produces no NaN or unbounded box.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/buildingDetails.test.ts`; expected missing exports/behavior.
- [ ] **Step 3: Extend `buildingStyle.ts` without moving layout.** Use merged box-buffer geometries from Three utilities for a subtle shop plinth and tower upper-floor setback, all inside the unit-height geometry. Move/extend the existing private detail derivation with entrances (thin dark door boxes), restrained cornices/sills, and hash-selected balconies. Clamp every detail to valid positive dimensions; foundations and tiny footprints skip optional detail.
- [ ] **Step 4: Update `Buildings.tsx` by replacement, not duplication.** Remove private `DetailBox` and `deriveDetails`; render new batches with the existing shared `DetailMesh` instancer. Keep `heightFor`, rise animation, compare roof tints, LOD and raycast handlers unchanged.
- [ ] **Step 5: Replace opaque selection.** Delete current selected `<meshStandardMaterial>` block at lines 466–484. `SelectionIndicator` uses a low-opacity `meshBasicMaterial` overlay with `depthWrite=false`, `Outlines`, a ground ring, and a noninteractive `Html` label showing the basename. Hover does not select or steal pointer events. Reduce detail hides all nonessential label furniture, not the selection itself.
- [ ] **Step 6: Run focused tests and lint.** `pnpm exec vitest run tests/buildingDetails.test.ts tests/compareAccent.test.ts tests/theme.test.ts && pnpm lint`; expect PASS. Browser visual check comes in Task 6.
- [ ] **Step 7: Request owner approval for the checkpoint.** Proposed commit: `feat: add architectural detail and clear building selection`.

### Task 3: Make streets neutral and dependency routes intentional

**Files:**
- Create: `components/city/roadGeometry.ts`, `components/city/dependencyRoutes.ts`, `components/city/DependencyRoutes.tsx`, `tests/roadGeometry.test.ts`, `tests/dependencyRoutes.test.ts`
- Modify: `components/city/Roads.tsx`, `components/city/CityScene.tsx`, `components/ui/ViewControls.tsx`, `components/city/Legend.tsx`, `tests/ui-restyle.test.ts`

**Interfaces:**
- Produces: `buildRoadGeometrySet(streets: StreetNetwork): { tarmacGeometry; pavementGeometry; curbGeometry; markingGeometry; crosswalkGeometry }`, geometries nullable exactly as today.
- Produces: `selectDependencyRoads(roads: readonly Road[], selectedId: string | null, mode: ConnectionMode): Road[]`; selected mode includes edges where `fromId === selectedId || toId === selectedId`, all returns all, off/none selected returns `[]`.
- Produces: `DependencyRoutes({ streets, roads, buildings })`; it reads connection mode/selection from the store and renders in logical edge direction `fromId → toId`.

- [ ] **Step 1: Write failing route and road tests.** Cover selected incoming/outgoing edges, dedupe, no selection, off/all, unknown building, and no-street fallback. Assert the road set is deterministic, contains no accent geometry, every position/normal/index is finite, and center markings do not continue through intersection rectangles.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/roadGeometry.test.ts tests/dependencyRoutes.test.ts`; expected missing modules/exports.
- [ ] **Step 3: Extract neutral road geometry.** Move `RibbonData`, `appendRibbon`, `offsetPolyline`, `appendQuad`, `buildGeometry`, and `appendCrosswalks` out of `Roads`. Delete `ROUTE_COLOR`, `ROUTE_Y`, `routeRoad` import, `roads`/`buildings` props, `accentData`, touched-corridor loops, and accent mesh/disposal. Add a separate pavement ribbon at `PAVEMENT_Y`, and split center-marking polylines around intersections before generating the dash UVs. Keep existing road/curb/crosswalk colors.
- [ ] **Step 4: Implement directional dependency routes.** Reuse one `buildStreetGraph(streets)` per network; call existing `routeAlongStreets(streets, from, to, graph)` and use the current Manhattan `routeRoad` only as the existing fallback. Render thin lines at y≈0.55 and small cones/arrowheads pointing from importer to imported. Read `connectionMode`; reduced motion freezes dash/arrow animation rather than hiding paths.
- [ ] **Step 5: Wire the scene and controls.** `CityScene` renders `<Roads streets={streets} />` plus `<DependencyRoutes streets={streets} roads={layout.roads} buildings={layout.buildings} />`; no scene props change. Add `Connection routes` segmented options Selected/All/Off to `ViewControls`. Update `Legend` route row text and remove the obsolete claim that broad accents always show.
- [ ] **Step 6: Update intentional test contracts.** In `ui-restyle.test.ts`, replace the requirement that `Roads` contains `routeAccent` with assertions that it calls `buildRoadGeometrySet` and has no `routeAccent`/touched-route loop; preserve `deriveStreetNetwork` integration and StatsBar tests. Update the pressed-option count from 7 to 10 due to three connection choices.
- [ ] **Step 7: Run focused suites.** `pnpm exec vitest run tests/roadGeometry.test.ts tests/dependencyRoutes.test.ts tests/streets.test.ts tests/roadRouting.test.ts tests/ui-restyle.test.ts tests/store-sim.test.ts`; expect PASS.
- [ ] **Step 8: Request owner approval for the checkpoint.** Proposed commit: `feat: clarify streets and selected dependency routes`.

### Task 4: Add bounded landscaping and street furniture

**Files:**
- Create: `components/city/sceneDetails.ts`, `components/city/StreetFurniture.tsx`, `tests/sceneDetails.test.ts`
- Modify: `components/city/CityScene.tsx`, `components/city/Districts.tsx`, `lib/city/theme.ts`

**Interfaces:**
- Produces: `deriveSceneFurniture(streets, districts, buildings): { lamps; benches; planters }`; entries contain `id`, `x`, `z`, and deterministic rotation/scale/color index as appropriate.
- Caps: 80 lamps, 40 benches, 60 planters per city; pure output sorted by item ID.
- Renders only `sceneDetailTier(buildings.length) === "full"`; pedestrians/vehicles/sim continue at their own thresholds.

- [ ] **Step 1: Write failing placement tests.** Repeat identical calls for deep equality; assert caps, finite values, no item strictly inside a building footprint expanded by 0.5u, and no lamp/bench inside tarmac. Include empty and tiny one-building layouts.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/sceneDetails.test.ts`; expected missing module.
- [ ] **Step 3: Implement deterministic placement.** Place lamps/benches along sampled street-side offsets `corridor.width / 2 + KERB_WIDTH + PAVEMENT_WIDTH / 2`; reject building/district collisions instead of trying to reroute streets. Place planters only on suitable district plaza/park patches away from buildings. Use a small hash seeded by stable corridor/district keys and cap after deterministic sorting.
- [ ] **Step 4: Render instanced furniture.** One shared cylinder/box geometry per part; lamps have pole/head instances, benches have seat/back instances, planters have tub/foliage instances. Use existing `SIM`/`TREE` palette conventions and add only theme keys, never replace pinned values.
- [ ] **Step 5: Preserve district/base clearances.** Keep every existing `Districts` ground, curb, hover, inset, and label behavior and `DioramaBase.GROUND_MARGIN=24`. Add `STREET_FURNITURE_COLORS = { metal:"#4A4038", glass:GROUND_COLORS.lampGlow, benchWood:"#9C6B45", planterTub:GROUND_COLORS.sidewalk }` to `lib/city/theme.ts`; update `tests/theme.test.ts` only to validate the additive keys and pinned hex values. Do not add decoration that overlaps districts or the slab.
- [ ] **Step 6: Run focused suites.** `pnpm exec vitest run tests/sceneDetails.test.ts tests/streets.test.ts tests/paths.test.ts tests/theme.test.ts`; expect PASS.
- [ ] **Step 7: Request owner approval for the checkpoint.** Proposed commit: `feat: add deterministic city landscaping and street furniture`.

### Task 5: Add independent atmosphere, weather, and scene polish

**Files:**
- Create: `components/city/Atmosphere.tsx`, `components/city/sceneLighting.ts`, `tests/atmosphere.test.ts`
- Modify: `components/city/CityScene.tsx`

**Interfaces:**
- Preserves `EnvParams` seven numeric fields and `SceneEnvContext`.
- Produces pure `lightingFor(env)` with existing key/hemisphere/ambient shape and `backdropFor(env): string`.
- Produces `Atmosphere({ env, bounds, detailTier })`; owns lighting refs, Canvas background color, and rain uniforms without using `simEnabled` or `envUniforms` as its clock.

- [ ] **Step 1: Write failing pure tests.** Assert noon/sunset/night colors and intensities remain finite and in valid ranges; rain points repeat by seed and remain inside the supplied bounds; detail tiers use deterministic particle caps; reduced-motion rain is static/hidden while wet ground remains.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/atmosphere.test.ts`; expected missing module.
- [ ] **Step 3: Extract and extend lighting.** Move current `lightingFor` (old `CityScene.tsx:97-129`) and `Lighting` (old lines 407–433) into the new modules. Damp key/hemisphere/ambient values and a Canvas CSS background color every frame in `Atmosphere`, including simulation-off states. No bloom/SSAO dependency or postprocessing pass.
- [ ] **Step 4: Add bounded rain.** Use a deterministic `THREE.Points`/line-segment buffer, one draw call, shader `uTime/uRain/uWind` updates through refs, fixed world bounds, max 350 particles at full and 150 at reduced, none at minimal. In reduced-motion mode freeze or hide streaks while preserving wet surfaces.
- [ ] **Step 5: Remove duplicate scene lighting.** Delete `lightingFor` and `Lighting` from `CityScene`; render `Atmosphere` outside the keyed city group. Set `gl.domElement.style.background` from the damped `backdropFor(env)` through the Three renderer ref, retaining `alpha:true` while producing the coordinated canvas backdrop; CSS transitions are not the frame-loop clock. `Environment.tsx` remains unchanged and continues consuming its existing `wet` parameter.
- [ ] **Step 6: Run focused tests.** `pnpm exec vitest run tests/atmosphere.test.ts tests/orbitMath.test.ts tests/theme.test.ts tests/store-sim.test.ts`; expect PASS.
- [ ] **Step 7: Request owner approval for the checkpoint.** Proposed commit: `feat: add responsive diorama lighting and weather`.

### Task 6: Integrate, measure, and finish the visual handoff

**Files:**
- Modify only integration comments/performance constants documented below in `components/city/*.tsx`, `components/city/*.ts`, `components/city/detailTier.ts`, `tests/theme.test.ts`, and `tests/ui-restyle.test.ts`. This plan deliberately does not edit shared `README.md`; leave product documentation to the workbench plan.

**Interfaces:**
- Final public scene remains `CityScene({ layout, changeSet })`.
- Final public client preferences remain existing fields plus `connectionMode`.

- [ ] **Step 1: Run every focused 3D test together.** `pnpm exec vitest run tests/detailTier.test.ts tests/buildingDetails.test.ts tests/roadGeometry.test.ts tests/dependencyRoutes.test.ts tests/sceneDetails.test.ts tests/atmosphere.test.ts tests/theme.test.ts tests/compareAccent.test.ts tests/orbitMath.test.ts tests/ui-restyle.test.ts tests/store-sim.test.ts tests/streets.test.ts tests/paths.test.ts tests/roadRouting.test.ts tests/sim-daycycle.test.ts tests/sim-engine.test.ts tests/sim-pedestrians.test.ts tests/sim-vehicles.test.ts`; expect PASS.
- [ ] **Step 2: Inspect the real app in a browser at 1440×900 and 1280×720.** Import the CityCode repo itself. Verify buildings/roofs/façades, neutral streets, selected incoming and outgoing routes, All/Off, hover label, selection visibility, plaza/furniture, day phases, rain with simulation on and off, and reduced motion. Check that no overlay label intercepts dragging.
- [ ] **Step 3: Exercise compare and guided overlays.** Previous commit/workdir must retain building positions, roof/status colors, cranes/rubble/moved line, and guided packet/source overlay behavior. No new route hue replaces a compare color.
- [ ] **Step 4: Profile the same repository before optional effects are accepted.** Record renderer frame pacing at <=400 buildings and a summarized/minimal city. If full detail fails to remain interactively smooth, reduce furniture/façade extras first, then rain, then shadow casting; never remove picking, selection, compare, or guided flow. Document fixed constant and reason in the owning file header.
- [ ] **Step 5: Check resource lifecycle.** Remount/reanalyze twice and inspect for accumulating `Html` labels, duplicate canvases, stale `envUniforms`, undisposed road/furniture/rain geometry, or cursor left as `pointer` after hover unmount. Fix only observed leaks in listed files.
- [ ] **Step 6: Run the complete gates.** `pnpm test`, `pnpm lint`, `pnpm exec tsc --noEmit --incremental false`, `pnpm build`; all must pass with no application console errors during the browser walkthrough.
- [ ] **Step 7: Record scene-specific implementation truths in owning file headers.** Document selected dependency routes by default, All/Off controls, final detail limits, and any measured degradation decisions in `CityScene.tsx`, `DependencyRoutes.tsx`, and `detailTier.ts`. Do not edit the shared `README.md`; its product-level update is owned by the other plan.
- [ ] **Step 8: Request owner approval for the final checkpoint.** Proposed commit: `feat: complete crafted diorama visual upgrade`.

## Final Anti-Regression Checklist

- [ ] Same graph produces the same building/district/street positions and deterministic detail placements.
- [ ] Static → compare never repositions the city.
- [ ] `CityScene` dynamic import/props in `app/page.tsx` are untouched.
- [ ] Existing 412-test behavior is preserved or explicitly updated for the three intended changes: neutral roads, connection options, new detail tiers.
- [ ] No route props/data are posted to APIs; no analysis/browser workflow behavior changed.
- [ ] No broad import-route asphalt covers the city when there is no selection.
- [ ] Night/rain still updates with `simEnabled=false`.
- [ ] No new dependencies, network assets, UI shell edits, or backend/parser changes.

**Deliverable:** A richer crafted miniature city with more architectural and environmental detail, intentional dependency visualization, clear selection, readable compare/guided overlays, and deterministic performance-aware rendering, completed without changing the application shell or analysis engine.
