# CityCode cohesive diorama workbench — design specification

Date: 2026-11-24
Status: Approved in conversation; awaiting written-spec review

## 1. Purpose and success criteria

Upgrade CityCode without replacing its working product core:

1. Make the website feel like one cohesive, polished developer workbench rather than a collection of floating panels.
2. Raise the quality and readability of the procedural 3D city—architecture, districts, roads, landscaping, lighting, weather, and interaction—while retaining the crafted miniature-diorama direction.
3. Make source code and the repository-analysis journey first-class, understandable parts of the product.

The intended balance is a visually memorable city that remains efficient for repository comprehension. Success is measured by a clear import-to-analysis-to-source workflow, a useful full-file code workspace, preserved context while comparing views, deterministic scene behavior, and stable rendering on real repositories.

## 2. User decisions

- Primary outcome: balanced visual showcase and developer workflow.
- Visual direction: crafted diorama with crisp light UI panels.
- Analysis depth: experience and flow improvements, retaining the parser/layout/LLM core except for narrowly scoped correctness fixes.
- Layout: reorganize into a cohesive workbench.
- Delivery constraint: no unrelated feature expansion and no new runtime dependencies required by this design.

## 3. Baseline and audit findings

The project is a local-first, single-user Next.js 16/React 19 application. TypeScript/TSX and Python source is walked and parsed into a deterministic `CodeGraph`, transformed into a server-side squarified-treemap `CityLayout`, and rendered with React Three Fiber. JSON snapshots, NDJSON progress, compare modes, LLM explanations, Repo Guidance, and guided playback already exist.

Baseline verification completed on 2026-11-24:

- 35 test files, 412 tests passed.
- ESLint clean.
- Production build and TypeScript check passed.

The user’s existing documentation move must remain untouched: deleted `docs/citycode-prd-v2.md`, deleted `docs/citycode-tech-stack-v2.md`, and untracked `docs/legacy/`.

### Current strengths to preserve

- Deterministic graph/layout, source geometry, procedural variation, simulation placement, and street routing.
- Frozen graph/layout reuse during compare switches.
- Existing instanced buildings, merged road ribbons, LOD cutoffs, and fixed-step simulation.
- Existing selection/camera requests and discrete guided-flow state; continuous per-frame values stay outside React.
- Existing graph-approved source-file access and bounded LLM inputs.
- NDJSON negotiated per request, with plain-JSON compatibility.
- Snapshot caching and persisted explanations/guides/workflows.

### Problems addressed by this design

- Import, file tree, inspector, compare summary, and guided code compete as independent floating overlays.
- Ordinary file selection has no source viewer; `CodePeek` is excerpt-only and only used by workflow demos.
- Import and compare do not share response validation. Compare success incorrectly follows fresh-import behavior, clearing context.
- Cache and skim provenance are not visible at the result surface.
- `repoKey` identifies a location, not an analysis revision; infinite-lived browser and server entries can become stale after same-path/same-HEAD reanalysis.
- Workdir identity hashes porcelain status rather than content, so repeated edits can retain an obsolete change identity.
- LOC overflow does not recover through the same skim signal as file-count overflow, and explicit skim also re-enforces the incompatible limit.
- Full/skim mode is inferred from graph shape, mislabeling valid full repositories with no extracted functions or edges.
- Later source reads can combine an old graph with newly edited files.

### Deliberately out of scope

- Reconstructing historical HEAD/HEAD~1 graphs or changing the semantic meaning of previous-commit comparison.
- Adding tsconfig alias/call-site parsing, new languages, an all-file workspace manifest, or README/config ingestion into the semantic graph.
- Moving parsing to workers or redesigning the tree-sitter runtime.
- Replacing the layout algorithm, snapshots, LLM providers, Repo Guidance generation, or guided timeline engine.
- Claiming model-inferred workflow order or narration is a verified call/data-flow fact.

These remain documented engine-level follow-ups; this redesign must not imply that they were solved.

## 4. Workbench information architecture

### Frame

- Compact product header: identity, current repository, connection/analysis status, Import/Reanalyze, and Repo Guidance.
- Left repository explorer: source metadata, analysis progress/provenance, warnings, file search, and tree.
- Flexible center city viewport: 3D scene, lightweight toolbar, comparison controls, and guided player.
- Resizable/collapsible right file workspace: Code and Details views. Compare detail is presented as contextual workspace content rather than another competing card.

### States

1. **Empty:** a focused import experience in the main content area, explaining the metaphor and accepting Local folder or GitHub URL input.
2. **Analyzing:** the same location becomes a visible stage tracker. Completed, active, upcoming, cache-hit, fallback, and failure states use the real NDJSON events.
3. **Ready:** the explorer and city are visible. Selecting a building/tree row opens the right file workspace at Code or Details according to the user’s last choice.
4. **Comparing:** graph/layout stay fixed. Current selection, active panel, and workflow context survive; only compare data and decoration change.
5. **Guided:** the player docks below the city and the shared right source panel follows the active step. No separate floating `CodePeek` placement remains.
6. **Narrow:** left and right regions become drawers; primary city controls remain reachable without overlapping panels.

### Session behavior

A different repository resets selection, source state, panel state intended to be repository-local, camera, and guided flow. Reanalysis starts a new analysis revision and invalidates revision-owned data. Static/previous/workdir switches do not invoke the fresh-import success path.

Keyboard focus is visible and restored when dialogs/drawers close. Modal dialogs receive and contain focus. Controls have usable touch targets and reduced-motion alternatives.

## 5. Source workspace

### Shared viewer

Refactor `CodePeek` behavior into a reusable `SourceViewer` with two modes:

- **Full-file mode:** file breadcrumb, real line numbers, syntax colors, symbol list/filter, declaration jump, go-to-line, server-backed in-file search with match navigation, exact-source copy for the selected/displayed range, and incremental range loading.
- **Guided-range mode:** active range highlight, dimmed context, controlled automatic scrolling, and an explicit open-full-file action.

The viewer uses the existing lightweight tokenizer as presentation-only highlighting, not as a semantic parser. Source text for copying remains exact; tab expansion or long-line presentation never changes copied text.

Reading tours use file IDs to load source even when no prebuilt excerpt exists. Unavailable source produces a reason and disables unavailable code actions rather than silently removing the panel. AI narration is labeled separately from graph-checked files and line ranges.

### Source API

Add `app/api/source/route.ts` for bounded ranges:

- Input: `repoKey`, `analysisId`, `fileId`, and a bounded 1-based line range. The default returns the file’s initial display chunk.
- Resolve the graph only from server-held revision metadata. The caller cannot submit a filesystem path.
- Accept only file IDs present in that exact graph revision.
- Enforce the existing 600,000-byte source ceiling and a bounded range size.
- Return exact lines, actual start/end/total lines, language, revision identity, and adjacent-range availability.
- Source search is server-backed by a focused sibling `app/api/source/search/route.ts`, returning bounded line/column matches for the same validated file and revision. Incomplete search results are labeled as bounded, never presented as exhaustive.

Responses and errors use shared structural guards. Unknown identities/files, malformed ranges, stale content, unreadable files, and oversized files have explicit readable states. A changed local file returns a stale-source conflict rather than text that disagrees with the old graph; the UI offers Reanalyze.

Large files load adjacent ranges near scroll boundaries and centered ranges for symbol/go-to-line/search jumps. Unloaded gaps are explicit; fabricated lines are never rendered.

### Shared contracts

Move `AnalyzeResponse` and its structural guards out of `ImportForm` into a client-safe analysis contract module. Import, compare, source, and streaming consumers share the relevant guards rather than casting unchecked response bodies.

## 6. Analysis flow and revision model

### Visible state machine

Keep one streamed `/api/analyze` request and no job registry. Extend the current milestone vocabulary with honest steps for cache checking, source acquisition/discovery, parsing, optional skim fallback, layout, save, and terminal completion. Include processed/total counts only where available. There is no invented percentage.

The UI retains recent completed stages, displays terminal provenance, and exposes source, short HEAD, cache status, full/skim status, warnings, Reanalyze, and Refresh compare alongside repository statistics.

The browser uses `AbortController` and monotonically increasing request identity. Closing/restarting/canceling prevents obsolete results from being applied. Server-side cancellation checks are best-effort between parser units; this does not promise to interrupt synchronous WASM work already executing.

### `analysisId`

The API supplies an opaque analysis revision derived from:

- normalized stable `repoKey` (source identity/location),
- HEAD SHA when present,
- local source-state fingerprint (or GitHub clone revision),
- explicit full/skim mode,
- an initial analysis-model version so future incompatible graph changes cannot reuse revision entries incorrectly.

`analysisId` is threaded through analysis responses, server revision stores, browser query keys, modal/session reset keys, explanations, guides, workflows, source requests, and persisted/rehydrated revision metadata. `repoKey` remains useful for repository-level labels and snapshot lookup, but never alone identifies derived analysis output.

Previous-commit data can be immutable for a given analysis revision. Workdir compare entries are refreshable and are not treated as infinitely fresh merely because their mode and repository path match.

### `changeId`

Compare data gets a separate identity. Previous-commit identity includes the analysis/base/head revisions. Workdir identity incorporates the actual patch content and content-derived untracked-file fingerprints in addition to status. Editing an already-modified or already-untracked file therefore changes the compare/summary identity.

Refresh compare bypasses stale client entries, recomputes the diff, and only reuses a change summary when its exact `changeId` still matches.

### Required fallback and provenance corrections

- LOC overflow throws `SkimRequiredError`, matching file-count overflow.
- Explicit skim builds do not reapply the full-parse LOC ceiling that prevents their recovery.
- `buildGraph` carries explicit full/skim provenance in its result; consumers do not infer it from no-functions/no-edges graph shape.
- Warm/snapshot compare responses preserve full/skim and revision metadata.
- The result UI displays summarized and cached provenance and keeps warnings discoverable after Import closes.

## 7. 3D visual system

### Architecture

Retain deterministic file-hash styles and the current meanings of height, footprint, position, and compare accents. Extend the existing cottage/townhouse/tower vocabulary with restrained beveled volumes, façade bands, entrances, sills, cornices, balconies, upper-floor setbacks, parapets, and rooftop equipment. Improve procedural window scale/readability and night lighting. Geometry never changes layout metrics or uses color to encode file type.

Split focused pure geometry/style derivation from React/Three component wiring so existing oversized renderer files do not grow into another monolith.

### Districts and streetscape

Enrich park/plaza/courtyard surfaces with deterministic planted areas, varied trees, benches, street lamps, and small civic details. Improve road intersections, sidewalks, kerbs, crossings, and markings while retaining merged geometry and correct clearance from district/building footprints.

Neutral streets are the default. Directional import/importee routes are emphasized for the selected building rather than painting broad route accents everywhere. World settings provide an optional all-connections view. Route emphasis never overloads compare-status colors.

### Atmosphere and interaction

Coordinate noon/sunset/night lighting, warm windows/lamp pools, weather-responsive materials, and lightweight rain. Page and viewport backdrops remain coherent with scene phase while text contrast stays readable. Avoid bloom/SSAO unless same-scene profiling demonstrates headroom.

Replace opaque selection coverage with a non-occluding outline/base treatment and subtle emissive response. Add a small hover file label. Keep camera movement interruptible and respect reduced motion across buildings, environment, compare markers, and guided flow.

### Performance rules

- No per-frame React state updates.
- Instance repeated architecture/landscape details and merge road/static geometry.
- Keep deterministic seeds and explicit geometry/material/texture disposal.
- Introduce detail tiers for façades, street furniture, weather, and shadows before lowering interaction responsiveness.
- Profile before/after on the same repository and machine; optional effects are reduced if sustained frame pacing regresses materially.
- Existing graph/layout output remains byte-identical for identical inputs, and compare switches never reposition buildings, districts, or street corridors.

## 8. Component and module boundaries

Indicative focused boundaries, not a wholesale directory rewrite:

- `app/page.tsx`: composition only; repository-success and compare-success behavior stay distinct.
- `components/workspace/`: workbench shell, repository explorer, analysis tracker, file workspace, and responsive panel behavior.
- `components/ui/SourceViewer.tsx`: shared full-file/guided rendering; existing `CodePeek` consumers migrate to it.
- `components/ui/useAnalysisSession.ts`: request sequencing, cancellation, progress, result application, and explicit refresh commands.
- `lib/analysis/`: shared analysis DTO guards and revision contracts.
- `lib/source/`: typed, graph-approved source reader and source-range/search contracts. Existing guidance source access reuses the same safety boundary where practical without changing guidance’s best-effort behavior.
- Existing `FileTree`, `InspectPanel`, `ExplainPanel`, `CompareBar`, `GuidanceModal`, and `DemoPlayer`: retain responsibilities and state models while adapting them to the workspace.
- `components/city/`: focused geometry/style helpers and atmosphere/detail layers; `CityScene` remains composition and `Simulation` retains its fixed-step engine.
- `lib/city/theme.ts`: single source for compare colors shared by scene, file tree, and legend without importing Three.js into the DOM bundle.
- `app/api/analyze/route.ts` and parser/diff/cache modules: narrowly changed for revision identity, explicit skim behavior, provenance, and fresh compare identity.

Functions and files stay within the project’s established size limits where practical. Interfaces needed by multiple UI regions are defined before implementation so independent work does not create conflicting contracts.

## 9. Error and degradation behavior

- Validate source IDs, revision IDs, ranges, search queries, and model/API response shapes at trust boundaries.
- Do not silently convert source failure into an empty viewer or treat AI-generated text as source fact.
- LLM 503/502 behavior remains readable and does not disable the city or source viewer.
- Import errors retain the active stage context and offer retry; cancellation is distinguishable from failure.
- Snapshot failure remains a cache miss; write failure remains best-effort.
- Source conflicts identify that the analysis is stale and offer Reanalyze.
- Unsupported/oversized source gets an explicit availability state; all file behavior remains local-only.
- Reduced-motion mode removes nonessential loops and automatic smooth scrolling without hiding active status or content.

## 10. Verification plan

### Automated regression coverage

- Same-HEAD local reanalysis invalidates browser/server explanations, guides, workflows, and compare entries as appropriate.
- A second edit to modified/untracked content changes `changeId` and prevents stale summaries.
- Older/cancelled requests cannot replace newer results.
- File-count and LOC cutoffs both recover into explicit skim; explicit skim works above the cutoff.
- Full constant-only TS/assignment-only Python is not labeled skim.
- Warm/snapshot compare retains analysis provenance and revision identity.
- Source range/search responses are exact and bounded; traversal, unknown IDs, wrong revisions, stale files, unreadable files, oversized files, and invalid ranges are rejected safely.
- New meaningful UI states use static-render/behavior tests rather than source-string assertions.
- Geometry/style helpers are deterministic, non-overlapping, bounded, and preserve compare palette/layout contracts.

### Observed browser verification

Exercise with a real local fixture and a larger repository:

1. Cold import and progress, cancel/retry, and stale-request replacement.
2. Snapshot reload with visible cached provenance.
3. File/building selection, source loading, symbol/search/go-to-line, exact copy, and source-stale recovery.
4. Static → previous/workdir → refresh compare with identical layout and preserved context.
5. Guide/workflow/reading tour synchronization with shared source display.
6. Wide, compact, and drawer layouts; keyboard-only navigation; reduced motion; readable day/night/weather states.
7. Console remains free of application errors and geometry/resource warnings.
8. Same-scene before/after rendering profile determines whether optional atmospheric effects remain enabled at each detail tier.

### Final gates

`pnpm test`, `pnpm lint`, TypeScript, and `pnpm build` must pass. The existing 412-test baseline is a floor: do not delete failing tests to make a redesign pass. Update README/module/workflow documentation to match the implementation and leave unrelated user documentation changes untouched.

## 11. Delivery note

Implementation should follow small end-to-end slices—shared contracts/revision correctness, workbench/source workspace, then 3D detail and final cross-flow profiling—using test-first changes for behavior fixes. Git commits, pushes, resets, rebases, and other git mutations require explicit owner instruction; creating this specification did not alter git history.
