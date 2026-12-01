# CityCode Workbench, Source Viewer, and Analysis Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace CityCode’s fragmented floating workflow with a cohesive repository workbench, a real revision-safe source viewer, transparent analysis progress, and fresh compare guidance while preserving the deterministic analysis/rendering core.

**Architecture:** Establish shared response contracts and explicit analysis/change identities first, then expose graph-approved source ranges/search. Build the client request/session state machine and workbench on those contracts, reuse `SourceViewer` for full files and guided steps, and finish with context-preserving compare refresh and accessibility/browser verification.

**Tech Stack:** Next.js 16.3.5 · React 19.2.8 · TypeScript 5 · Tailwind CSS 4 · TanStack React Query 5.103 · Zustand 5 · simple-git 3.36 · web-tree-sitter 0.27 · Vitest 5 · pnpm 10.33.2 · Node 24 · Windows/PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-24-citycode-cohesive-workbench-design.md` (read the whole spec). The sibling plan `docs/superpowers/plans/2026-11-24-citycode-diorama-upgrade.md` owns all 3D-only files and is independent.

## Global Constraints

- Audited baseline: 412 passing tests in 35 files, clean lint, passing TypeScript/build. Never delete failing tests to reach green. Update expectations only for intentional API/UX contracts in this plan.
- Local-first single-user product: no database, auth redesign, cloud endpoint, job registry, or new runtime dependencies.
- Supported source remains `.ts`, `.tsx`, `.py` only. Do not add an all-file manifest, README ingestion, path-alias resolution, historical graph reconstruction, parser workers, or new languages.
- `analysisId` identifies parsed source state; `changeId` identifies compare state. `repoKey` alone is never a derived-cache identity.
- Source endpoints accept only server-held `repoKey + analysisId + fileId` and ranges/search text; never accept a client filesystem path. Unknown IDs and traversal-shaped IDs fail closed.
- Existing graph/layout must stay deterministic. Static/compare layouts remain frozen and byte-identical for a given analysis. Do not change `lib/city/layout.ts`, 3D scenes, simulation, or their visual contracts.
- Use structural guards at every new/changed HTTP trust boundary. Constrain type, length, format, line ranges, source bytes, and search result counts before processing.
- Preserve optional-LLM degradation and per-provider behavior; city/source features still work without API keys. Never expose secrets or raw stack traces.
- Use `AbortController`/request sequencing for stale-result protection. Parser cancellation is best-effort between file units; do not claim active synchronous WASM calls can be interrupted.
- Write tests before each behavior change, write each implementation file immediately after designing it, and avoid `as any`, `@ts-ignore`, `@ts-expect-error`, empty catch blocks, and invented progress percentages.
- Follow current SSR testing style (`createElement` + `renderToStaticMarkup`) and pure/store/route tests. Do not add source-string-only assertions for new behavior.
- Do not run git mutations unless the owner explicitly approves that checkpoint. Commit commands below are proposals, not blanket authorization.

## Review Focus

1. **Empty, CRLF, BOM, Unicode, and long-line sources:** exact line boundaries and literal search columns, including no phantom trailing line; tests in Task 4.
2. **Abort/success races at three moments:** cancel before parsing, during parsing, and just before result application; only the current noncancelled request may change state; tests in Tasks 2 and 6.
3. **A full constant-only file versus a true skim:** explicit provenance must not confuse empty functions/edges with skim; tests in Task 2.
4. **Traversal, absolute, tilted slash, encoded separator, regex-like, and >200-character source inputs:** IDs are exact graph members only and search is literal/bounded; tests in Task 4.
5. **A second edit that preserves git porcelain status:** compare `changeId`/summary identity must change even when `M file.ts` does not; tests in Task 5.

## Current Architecture and Exact Problems Being Removed

- `components/ui/ImportForm.tsx` contains the full API DTO plus guards, streaming fetch, input state, and mutation. `CompareBar.tsx` separately casts an essentially unchecked response as `AnalyzeResponse`.
- `app/page.tsx` uses one `handleSuccess` for import and compare; compare therefore clears selection, stops demos, closes Import, and opens the file tree.
- `repoKey` is only `source:repoPath`. Explanation/guide/workflow/compare browser keys use `staleTime: Infinity`, while several server caches also omit a content revision.
- `lib/parser/buildGraph.ts` throws generic `Error` for LOC overflow and rejects explicit skim above the same cutoff. `finalizeBuilt()` infers skim from zero functions/edges.
- Guidance later reads disk directly, so old graph metadata can mix with new source. Only guided workflows have excerpts; ordinary file inspection has no source API.
- Workdir `workdirHash` currently hashes only `git status --porcelain -uall`; summaries and query identities can outlive a second content edit.
- `app/page.tsx`, `app/globals.css`, and existing UI components implement independent import/tree/inspector/compare/code overlays rather than a shared responsive workbench.

## File Ownership and Exact Changes

### New files

| File | Responsibility and public contract |
|---|---|
| `lib/analysis/contracts.ts` | Client-safe `AnalyzeRequest`, `AnalyzeResponse`, source DTOs, `isAnalyzeResponse`, and narrow ID/range guards. No server imports. |
| `lib/analysis/identity.ts` | Node crypto `ANALYSIS_MODEL_VERSION = 1`, `computeAnalysisId`, `computeCommitChangeId`, `computeWorkdirChangeId`. Full 64-hex IDs. |
| `lib/analysis/record.ts` | Server-only `AnalysisRecord`, `createAnalysisRecord`, `analysisRecordFromSnapshot`, `toAnalyzeResponse`, and snapshot conversion. |
| `lib/analysis/requestGate.ts` | Client `AnalysisRequestGate`: begin/cancel/isCurrent/dispose and latest-request sequence ownership. |
| `lib/source/reader.ts` | Server-only graph-approved exact source read, size/freshness checks, bounded ranges/search, typed `SourceReadError`. |
| `app/api/source/route.ts` | Validated bounded source range endpoint. |
| `app/api/source/search/route.ts` | Validated literal source search endpoint, first 100 matches plus complete count/`hasMore`. |
| `app/api/analyze/pipeline.ts` | Server-only pipeline extracted from route so `route.ts` owns HTTP negotiation/streaming only. |
| `components/ui/useAnalysisSession.ts` | Browser request lifecycle, progress, cancellation, result/reanalyze/apply-compare behavior. |
| `components/ui/useSourceFile.ts` | Revision-keyed TanStack source ranges and literal searches; adjacent/centered range helpers. |
| `components/ui/SourceViewer.tsx` | Shared full-file/guided renderer, exact lines, highlighting, search, symbols, go-to-line, copy, explicit failures. |
| `components/workspace/WorkbenchShell.tsx` | Header, left/center/right regions, responsive drawers, main empty/ready composition. |
| `components/workspace/AnalysisTracker.tsx` | Completed/active/upcoming stages with no invented percentages and terminal provenance. |
| `components/workspace/RepositorySidebar.tsx` | Repository metadata/provenance/warnings and existing `FileTree`. |
| `components/workspace/FileWorkspace.tsx` | Code/Details tabs, source viewer guided handoff, source-stale Reanalyze action. |
| `components/workspace/Drawer.tsx` | Focus managing responsive drawer with labelled dialog, Escape, and focus restore. |
| `tests/analysisContracts.test.ts` | DTO acceptance/rejection and exact response contracts. |
| `tests/analysisRevision.test.ts` | Deterministic identity, strict current revision store, invalidation and snapshot migration. |
| `tests/sourceApi.test.ts` | Exact ranges/search, CRLF/Unicode/empty/long lines, security/stale/size failures. |
| `tests/requestGate.test.ts` | Cancel/replacement sequencing and abort signals. |
| `tests/analysisTracker.test.ts` | Stage-plan/history presentation data before SSR checks. |
| `tests/sourceViewer.test.ts` | Static line/active/loading/error/empty states and range helper behavior. |
| `tests/helpers/analysis.ts` | Small shared fake graph/layout/record/request builders; no app-state mutation. |

### Existing product files

| File | Lines/area now | Required removal/addition |
|---|---|---|
| `components/ui/ImportForm.tsx` | 23–254 DTO/fetch; 256–338 component | Remove embedded guards and mutation/fetch; re-export shared type temporarily if useful, accept `busy`, `error`, `onSubmit`, and render passed analysis state. |
| `components/ui/CompareBar.tsx` | 31–107 requests; 109–219 cards | Use shared guarded compare fetch and revision keys; separate mode tabs from `DiffSummary`; add explicit refresh and do not invoke fresh-import behavior. |
| `components/ui/ProgressStage.tsx` | 16–46 | Keep stage-label mapping in one exported client-safe map; render stage status supplied by `AnalysisTracker`. |
| `app/api/analyze/route.ts` | 88–533 | Retain JSON/NDJSON parsing and HTTP only. Move pipeline/build/snapshot helpers to `pipeline.ts`; pass `request.signal`; support cancelled terminal error and explicit analysis/change IDs. |
| `lib/progress.ts` | 24–47 events | Add `"checking-cache"`, `"skimming"` and optional `cancelled: true` on an error event; strictly whitelist stages instead of arbitrary string casts. |
| `lib/parser/buildGraph.ts` | 17–102 options/errors; 125–289 loops | Add `skim: boolean` to result, remove misleading `isSkimResult`, make both cutoffs throw `SkimRequiredError`, do not cap explicit skim by full LOC limit, add bounded file progress and `signal`. |
| `lib/llm/graphCache.ts` | 21–212 | Replace graph-only/latest-path behavior with revision records keyed by `analysisId` plus current repo pointer; key all derived entries by analysis/change identity; invalidate an old revision after replacement. |
| `app/api/explain/route.ts` | 30–103 | Require `analysisId`, resolve only current revision, cache by analysis/file, accept persisted data only when snapshot ID matches, pass source stats for any source-aware reads. |
| `app/api/guidance/route.ts` | 38–143 | Same revision requirement; guide key/analysis context and fresh source stats; preserve model selection/probe behavior. |
| `app/api/guidance/workflow/route.ts` | 32–109 | Require `analysisId`, key trace by analysis/model/workflow, pass expected file stats to source reads. |
| `app/api/guidance/ask/route.ts` | 32–121 | Require `analysisId` and use it for guide/cache/append operations without changing question limits/model behavior. |
| `app/api/summarize/route.ts` | 37–169 | Require `analysisId`, derive exact `changeId` from stored diff, key warm/persisted summary by that identity. |
| `lib/snapshot/schema.ts` | 27, 53–156 | Bump `SNAPSHOT_VERSION` from 2 to 3; add required `analysisId` and validate 64 hex; keep old snapshots as misses only. |
| `lib/snapshot/load.ts` | 94–104 | Require expected `analysisId` for persisted guide lookup and reject mismatches; generic load still returns Snapshot/undefined. |
| `lib/snapshot/key.ts` | 49–57 | `compareSummarySlot(mode, stateId)` now receives full `changeId`; file naming remains `(repoKey, headSha)`. |
| `lib/git/workdir.ts` | 71–97 | Move hash after full diff/untracked collection; include status, actual diff, and sorted untracked regular-file content hashes; retain deterministic sorting/errors. |
| `lib/diff/apply.ts` | 46–67 | Add optional `changeId` to `ChangeSet`; route always attaches it. Pure classification remains unchanged. |
| `lib/llm/guidePrompts.ts` | 94–125, 181–204 | Add optional `{ skim?: boolean }` provenance to guide/ask prompt builders and provider calls; remove graph-shape inference. |
| `lib/llm/keyFiles.ts` | 75–140 | Accept optional expected file stats and skip stale/unreadable/oversized files through the shared reader; retain ranking/budgets/best-effort behavior. |
| `lib/guidance/sources.ts` | 17–38 | Delegate graph-approved reads to `lib/source/reader`; accept expected stats; preserve skip failures. |
| `app/page.tsx` | Entire 355-line file | Replace overlay orchestration with `WorkbenchShell`; pass unchanged `CityScene({ layout, changeSet })`; distinguish import success from compare success; no CityScene/module rewrite. |
| `app/globals.css` | Entire 240-line file | Introduce workbench sizing, panel/toolbar/code states, responsive grid/drawers, focus/touch/reduced-motion rules using current Geist/warm-diorama tokens. |
| `components/ui/StatsBar.tsx` | 44–55 | Accept optional `fromCache`, `skim`, head/source display props with current four stats/classes preserved so sibling tests still pass. |
| `components/ui/FileTree.tsx` | 38–49 palette; 101–332 UI | Replace drifted hardcoded status colors with existing `COMPARE_ACCENTS`; adapt to left explorer; selection still uses `select` + `requestFocus`; no new parsed-file types. |
| `components/ui/InspectPanel.tsx` | Entire 241-line file | Become Details tab content; symbol/import rows call supplied `onOpenCode(fileId,startLine)` then select/focus as appropriate; preserve explanation and metadata. |
| `components/ui/ExplainPanel.tsx` | 30–53 | Include `analysisId` in request/query key/body and retain cached badge/no-retry behavior. |
| `components/ui/CodePeek.tsx` | Entire 91-line file | Remove after all callers migrate to `SourceViewer`; no compatibility duplicate remains. |
| `components/ui/DemoPlayer.tsx` | 22, 164–182, 306–318 | Request guided source through `FileWorkspace`; remove absolutely positioned `CodePeek` and show unavailable state accurately. Keep playback/store/camera logic. |
| `components/ui/GuidanceModal.tsx` | Props, helper requests, query keys/remount | Require `analysisId` in probe/generate/workflow/ask requests and query keys; preserve generated guide session semantics; use shared `Drawer`/dialog focus behavior where applicable. |
| `README.md`, `lib/README.md`, `PROJECT_PLAN.md` | Current user/module/status docs | After implementation, update actual workbench/source/provenance/revision/cancellation behavior without resurrecting or editing `docs/legacy`. |

### Explicit do-not-touch list

`components/city/**`, `components/ui/ViewControls.tsx`, `lib/store.ts`, `lib/city/theme.ts`, `lib/city/layout.ts`, `lib/city/streets.ts`, `lib/city/streetGraph.ts`, `lib/city/blockInsets.ts`, `lib/city/paths.ts`, `lib/sim/**`, `lib/parser/extract.ts`, `lib/parser/resolve.ts`, `lib/parser/sitter.ts`, `lib/git/local.ts`, `lib/git/diff.ts`, `lib/llm/client.ts`, `lib/llm/openAiClient.ts`, `lib/llm/anthropicClient.ts`, `lib/llm/models.ts`, `lib/guidance/flowStore.ts`, `lib/guidance/timeline.ts`, `lib/guidance/ground.ts`, all `.agents/**`, `.env*`, `docs/legacy/**`, and user-deleted docs. The 3D plan owns its separate test files; do not edit them here except where shared Store/API changes force a compile correction (coordinate before changing ownership).

## Exact Shared Interfaces

```ts
export interface AnalyzeResponse {
  analysisId: string; // /^[0-9a-f]{64}$/
  graph: CodeGraph;
  layout: CityLayout;
  warnings: { path: string; message: string }[];
  repoKey: string;
  changeSet?: ChangeSet; // changeId is required by this API guard when changeSet exists
  fromCache?: true;
  skim?: true;
}

export interface AnalysisRecord {
  analysisId: string;
  stateFingerprint: string;
  fileStats: SnapshotFileStats;
  skim: boolean;
  graph: CodeGraph;
  layout: CityLayout;
  warnings: BuildWarning[];
}

export interface SourceFileRequest {
  repoKey: string;
  analysisId: string;
  fileId: string;
}

export interface SourceRangeRequest extends SourceFileRequest {
  startLine?: number; // default 1
  endLine?: number;   // default startLine + 399
}

export interface SourceSearchRequest extends SourceFileRequest {
  query: string; // trimmed length 1–200; literal, never a regular expression
}

export interface SourceRangeResponse {
  analysisId: string;
  fileId: string;
  language: FileLanguage;
  startLine: number;
  endLine: number; // 0 only for a zero-line file
  totalLines: number;
  lines: string[];
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface SourceSearchResponse {
  analysisId: string;
  fileId: string;
  query: string;
  matches: { line: number; column: number; preview: string }[];
  matchCount: number;
  hasMore: boolean;
}
```

`computeAnalysisId` hashes, with NUL delimiters and SHA-256, `citycode-analysis-v1`, `repoKey`, `headSha ?? "none"`, `stateFingerprint`, and `"skim"|"full"`. `computeCommitChangeId(analysisId, diff)` hashes `"prev"`, analysis/base/head (`"none"` fallback). `computeWorkdirChangeId(analysisId, workdirHash)` hashes `"workdir"`, analysis ID, and the content-derived workdir hash.

Source limits: 600,000 bytes, default/maximum 400 inclusive lines per request, query trimmed to 1–200 characters, literal case-insensitive first match per line, first 100 detailed matches returned while `matchCount` counts every matching line and `hasMore = matchCount > matches.length`.

---

### Task 1: Extract one checked API contract before changing behavior

**Files:**
- Create `lib/analysis/contracts.ts`, `tests/analysisContracts.test.ts`, `tests/helpers/analysis.ts`

**Interfaces:** Produces `AnalyzeRequest`, `AnalyzeResponse`, `isAnalyzeResponse`, `isRevisionId`, and shared fake valid `makeAnalysisResponse()` used by contract/UI tests. **Do not activate the stricter guard in existing components yet:** Tasks 1–2 leave the running app on its current guard; Task 3 emits IDs and atomically migrates every browser caller.

- [ ] **Step 1: Write failing contract tests.** Include accepted static/compare/skim/cache responses; reject missing/invalid `analysisId`, compare change missing `changeId`, negative/NaN geometry, stale old DTO with only `repoKey`, malformed warnings, and unsupported language. Test only shape acceptance here; actual server ID production comes in Task 3.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/analysisContracts.test.ts`; expected missing `lib/analysis/contracts.ts`.
- [ ] **Step 3: Implement the shared contract without rewiring the app.** Transfer `isRecord` through `isAnalyzeResponse` from `ImportForm` into the shared module, add required `analysisId` and conditional `changeSet.changeId`, and export shared request types. Leave the existing embedded guard in place for Tasks 1–2; Task 3 removes it while activating the new response shape everywhere.
- [ ] **Step 4: Record the atomic migration boundary.** `fetchAnalyzeJson(request, signal?)` is the shared plain-JSON helper used when Task 3 migrates CompareBar. Do not change runtime callers in this task, so there is no interval where the client requires an ID the server does not yet emit.
- [ ] **Step 5: Run contract/lint gates.** `pnpm exec vitest run tests/analysisContracts.test.ts && pnpm lint`; expect PASS and no remaining server-only imports in the shared contract module.
- [ ] **Step 6: Request owner approval.** Proposed commit: `refactor: share validated repository analysis contracts`.

### Task 2: Make skim, progress, and cancellation truthful end to end

**Files:**
- Create `app/api/analyze/pipeline.ts`, `tests/analysisTracker.test.ts`
- Modify `lib/parser/buildGraph.ts`, `app/api/analyze/route.ts`, `lib/progress.ts`, `components/ui/ProgressStage.tsx`, `tests/buildGraph.test.ts`, `tests/progress.test.ts`

**Interfaces:**
- `BuildGraphResult { graph; warnings; skim: boolean }`; remove `isSkimResult(graph)`.
- `SkimRequiredError` takes `{ kind: "files" | "loc", count: number, limit: number }` and emits the existing file-count or LOC readable message from that discriminated input.
- `BuildGraphOptions.signal?: AbortSignal`; progress union adds `{stage:"file"; processed:number; total:number}`.
- `AnalysisStage = "checking-cache" | "cloning" | "walking" | "parsing" | "skimming" | "layout" | "saving" | "loading-snapshot"`.
- NDJSON error may be `{type:"error"; error:"CityCode: analysis cancelled"; cancelled:true}`.
- `runAnalyzePipeline(record, notify, signal, testOptions?)` accepts an optional **server-test-only** `{ buildOptions?: Pick<BuildGraphOptions, "maxParseFiles" | "maxTotalLoc"> }`; it never reads threshold overrides from the request JSON or client.
- `pipelineRows(request, history, settled)` returns stage-row display models used by the UI in Task 6.

- [ ] **Step 1: Add failing bug-regression tests.** LOC cutoff must reject with `SkimRequiredError`; explicit `{skim:true,maxTotalLoc:10}` above the cutoff must succeed with `skim:true`; a route invoked through `runAnalyzePipeline(..., {buildOptions:{maxTotalLoc:10}})` recovers with `skim:true`; full constant-only TS and assignment-only Python return `skim:false`; direct `buildGraph(...,{skim:true})` returns skim true.
- [ ] **Step 2: Add failing stream/cancellation tests.** Unknown stage strings must be rejected, cache-check appears before discovery, fallback emits skimming, parsed counts are bounded/throttled, `cancelled:true` round-trips, and an aborted request never emits `type:"result"`.
- [ ] **Step 3: Run RED.** `pnpm exec vitest run tests/buildGraph.test.ts tests/progress.test.ts tests/analysisTracker.test.ts`; identify the new failing assertions before editing production code.
- [ ] **Step 4: Implement explicit build provenance and signal checks.** Return `skim` at both returns. Introduce a cutoff error carrying kind/count/limit or a stable message consumed by the same skim signal; remove the old generic-only `locCutoffError` behavior and `isSkimResult`. Call `signal.throwIfAborted()` before each file, after each awaited extraction, before layout/save/result. Emit per-file progress internally but stream at processed 1, then every 25, then total to avoid 1,500 network events.
- [ ] **Step 5: Split HTTP from pipeline execution.** Move helpers to `app/api/analyze/pipeline.ts` without changing snapshot/compare lookup order. `route.ts` owns validation, content negotiation, stream encoding, and cancellation. Emit checking-cache before snapshot lookup; on fallback emit skimming rather than moving back into ordinary full parsing copy.
- [ ] **Step 6: Build stage display models from real events.** Cold local stages = checking-cache/walking/parsing/layout/saving; GitHub inserts cloning. Snapshot hit closes immediately with loaded provenance; fallback inserts skimming; completed runs no longer show upcoming rows. Percent appears only for `processed/total` parsing with total > 0.
- [ ] **Step 7: Run focused suites.** `pnpm exec vitest run tests/buildGraph.test.ts tests/progress.test.ts tests/analysisTracker.test.ts tests/snapshot.test.ts && pnpm lint`; PASS. Keep the existing byte-compatible plain JSON fields except intentional new metadata.
- [ ] **Step 8: Request owner approval.** Proposed commit: `fix: make analysis fallback progress and cancellation reliable`.

### Task 3: Introduce analysis revisions through stores, snapshots, and LLM routes

**Files:**
- Create `lib/analysis/identity.ts`, `lib/analysis/record.ts`, `tests/analysisRevision.test.ts`, `tests/helpers/analysis.ts`
- Modify `lib/llm/graphCache.ts`, `lib/snapshot/schema.ts`, `lib/snapshot/load.ts`, `lib/snapshot/key.ts`, `lib/diff/apply.ts`, `app/api/analyze/pipeline.ts`, all LLM routes listed above, `lib/llm/guidePrompts.ts`, `lib/llm/keyFiles.ts`, `lib/guidance/sources.ts`, `components/ui/ImportForm.tsx`, `components/ui/CompareBar.tsx`, `components/ui/ExplainPanel.tsx`, `components/ui/GuidanceModal.tsx`, `app/page.tsx` (revision props/key only), `tests/llm.test.ts`, `tests/snapshot.test.ts`, `tests/guidanceRoute.test.ts`, `tests/guidePrompts.test.ts`

**Interfaces:** Use the exact `AnalysisRecord` and ID functions above. `storeAnalysis(record)` stores by analysis ID and updates the current repo pointer. `getStoredAnalysis(repoKey, analysisId)` succeeds only when both match the current repo revision. `getStoredGraph(repoKey, analysisId)` returns that record’s graph. Derived APIs take analysis/change identity rather than repo/HEAD.

- [ ] **Step 1: Write failing identity and current-revision tests.** Pin 64-hex determinism, source/mode/fingerprint differences, repo+ID mismatch, replacement invalidation, and no stale summary/guide/workflow access after reanalysis. Prove an untouched persisted explanation can be rehydrated through the new revision while an edited file’s entry cannot.
- [ ] **Step 2: Write failing snapshot/API migration tests.** Snapshot v3 roundtrip includes `analysisId`; v2 is a miss. Explain/guidance/workflow/ask/summarize requests missing or using the wrong `analysisId` fail before LLM calls. Constant-only full prompt does not contain “summarized mode”; explicit skim does.
- [ ] **Step 3: Run RED.** `pnpm exec vitest run tests/analysisRevision.test.ts tests/llm.test.ts tests/guidanceRoute.test.ts tests/snapshot.test.ts tests/guidePrompts.test.ts`.
- [ ] **Step 4: Implement IDs and records at one boundary.** `createAnalysisRecord` computes fingerprint/stats before storage and computes ID exactly once. `analysisRecordFromSnapshot` validates stored ID against the same derivation. `toAnalyzeResponse` always emits `analysisId`, graph/layout/warnings/repoKey and optional cache/skim/change fields. Cold and snapshot paths use this single record construction.
- [ ] **Step 5: Replace path identity atomically across server and browser callers.** Remove `storeGraph` in favor of `storeAnalysis`. Drop the previous revision’s warm derived entries on replacement, retain per-model distinctions, and key summaries `(analysisId,fileId)`, guides `(analysisId,modelId)`, workflows `(analysisId,modelId,workflowId)`, and compare summaries/diffs by analysis/change identity. In this same step, remove ImportForm’s embedded guard, activate the shared guard for import/compare, send `analysisId` from ExplainPanel/CompareBar/GuidanceModal, and change the guidance remount key in `app/page.tsx`. Update all test helpers too, so there is no partially migrated runtime state and TypeScript stays green.
- [ ] **Step 6: Migrate snapshots and persisted reads.** Bump to v3 and include analysis ID in `minimalSnapshot`. `loadSnapshotGuide(repoKey, headSha, modelId, analysisId)` returns no guide on mismatch. Every LLM route resolves `AnalysisRecord` first and treats snapshot data as valid only for that exact analysis. Preserve file-key `(repoKey,headSha)` and untouched-summary carry-over behavior.
- [ ] **Step 7: Make later source reads revision-aware.** Pass `record.fileStats` to `selectKeyFiles` and `readSourceLines`. Implement the foundational `readGraphSource(graph,fileId,expectedStats?)` function in `lib/source/reader.ts` during this step as the single shared boundary; Task 4 adds its range/search wrappers and completes the full endpoint tests rather than allowing a second direct-read implementation.
- [ ] **Step 8: Attach change IDs at analysis time.** Add `changeSet.changeId` in the pipeline after classification, using the appropriate identity helper. Store diffs by analysis ID so `/api/summarize` in Task 5 cannot unknowingly use a previous revision.
- [ ] **Step 9: Run focused migration suites and TypeScript.** `pnpm exec vitest run tests/analysisRevision.test.ts tests/llm.test.ts tests/guidanceRoute.test.ts tests/guidance.test.ts tests/guideGround.test.ts tests/guidePrompts.test.ts tests/snapshot.test.ts tests/progress.test.ts && pnpm exec tsc --noEmit --incremental false`; PASS.
- [ ] **Step 10: Request owner approval.** Proposed commit: `fix: bind analysis caches to explicit repository revisions`.

### Task 4: Add secure exact source ranges and literal search

**Files:**
- Create `lib/source/reader.ts`, `app/api/source/route.ts`, `app/api/source/search/route.ts`, `tests/sourceApi.test.ts`
- Modify `lib/analysis/contracts.ts`, `lib/guidance/sources.ts`, `lib/llm/keyFiles.ts`

**Interfaces:** Use `SourceRangeResponse`, `SourceSearchResponse`, shared `SourceReadError { code, status }`, and the exact three request shapes declared above. `POST /api/source` consumes `SourceRangeRequest`; `POST /api/source/search` consumes `SourceSearchRequest`. Responses never contain absolute paths or source contents outside the authorized file/range.

- [ ] **Step 1: Write failing exactness tests.** Analyze a temp fixture, then request default range 1–2, clamped end, centered later range, zero-line source, CRLF, BOM, Unicode before a match, and literal `.`/`[` search. Assert columns are 1-based JavaScript UTF-16 indexes, matching editor behavior; preview may be capped at 240 chars but returned range lines and copy input remain exact.
- [ ] **Step 2: Write failing security/failure tests.** Try `../x`, absolute paths, backslash separators, URL-encoded separators, unknown repo/analysis/file, wrong revision, `startLine=0`, reversed ranges, >400 lines, query length 0/201, >600,000 bytes, unreadable/missing, and edited `(size,mtimeMs)`. Expected: unknown/invalid 400, stale 409, oversize 413, unreadable 422; no outside file is read and no absolute path leaks into response JSON.
- [ ] **Step 3: Run RED.** `pnpm exec vitest run tests/sourceApi.test.ts`; expected missing routes/reader.
- [ ] **Step 4: Implement the single graph-approved reader.** Resolve `AnalysisRecord` through `getStoredAnalysis`, verify `fileId` by exact graph membership, join `graph.repoPath` with graph-owned POSIX segments, `lstat` and refuse nonregular files. For local revisions compare stat size/mtime to `record.fileStats[fileId]` before reading; use 600,000 bytes and explicit typed errors. Reuse `splitLines` semantics from guidance so empty/trailing lines match LOC.
- [ ] **Step 5: Implement range and literal search routes.** Range defaults to 1–400, clamps only the end to the real file total, rejects otherwise invalid input, and returns adjacency flags. Search scans all authorized lines case-insensitively, records first match per line/1-based column, scans for the complete match count, retains only first 100 detailed rows and sets `hasMore`. No regex construction. Use lowercased indexes only when case-folding preserves string length; otherwise compare same-length original slices so Unicode case folding cannot shift the reported column.
- [ ] **Step 6: Migrate guidance readers to this boundary.** `readSourceLines(graph,fileIds,expectedStats?)` and `selectKeyFiles(graph,expectedStats?)` catch `SourceReadError` and preserve their existing best-effort skip behavior. No guidance excerpt algorithm or model-output grounding changes.
- [ ] **Step 7: Run focused gates.** `pnpm exec vitest run tests/sourceApi.test.ts tests/guideGround.test.ts tests/guidance.test.ts tests/analysisRevision.test.ts && pnpm lint`; PASS.
- [ ] **Step 8: Request owner approval.** Proposed commit: `feat: expose revision-safe repository source`.

### Task 5: Make workdir content identity and compare summaries refreshable

**Files:**
- Modify `lib/git/workdir.ts`, `app/api/summarize/route.ts`, `lib/snapshot/key.ts`, `lib/analysis/identity.ts`, `tests/workdir.test.ts`, `tests/analysisRevision.test.ts`

**Interfaces:** Existing `workdirDiff(repoPath): Promise<WorkdirDiff>` remains. Its hash now covers status, full tracked diff, and sorted untracked file content. Summary bodies require `analysisId`; `compareSummarySlot("prev"|"workdir", changeId)` persists under the exact compare identity.

- [ ] **Step 1: Write two failing regression tests.** Initialize a real temp git repo, call `workdirDiff`, edit `A.ts` to changed content B, call again, then edit it to C without changing its `M A.ts` status and assert hash changes. Repeat for an existing untracked file edited twice. Also assert byte-identical untouched state yields the same summary identity.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/workdir.test.ts tests/analysisRevision.test.ts`; current status-only hash should fail the new repeated-edit assertions.
- [ ] **Step 3: Implement streaming untracked content hashes.** Keep `fullDiff` in outer scope, parse patch details unchanged, then hash NUL-labelled status/full diff and each sorted untracked path with file bytes via `createReadStream`/`for await`. Use `lstat`, and hash an explicit nonregular marker for symlink/nonfile rather than following it outside the repo. Compute no `workdirHash` before this data exists.
- [ ] **Step 4: Bind `/api/summarize` to analysis and change identities.** Resolve `AnalysisRecord`, retrieve its stored diff, compute same change ID as analyze, check warm cache by that ID, and use the same slot for persisted reads/writes. Requests for old analysis/diff IDs fail before an LLM call. Clean summaries follow the identical key rules.
- [ ] **Step 5: Run focused tests.** `pnpm exec vitest run tests/workdir.test.ts tests/analysisRevision.test.ts tests/snapshot.test.ts`; PASS.
- [ ] **Step 6: Request owner approval.** Proposed commit: `fix: identify working-directory changes by content`.

### Task 6: Build the cancellable client analysis session and import/progress UI

**Files:**
- Create `lib/analysis/requestGate.ts`, `components/ui/useAnalysisSession.ts`, `components/workspace/AnalysisTracker.tsx`, `tests/requestGate.test.ts`
- Modify `lib/analysis/contracts.ts`, `components/ui/ImportForm.tsx`, `components/ui/ProgressStage.tsx`

**Interfaces:** `useAnalysisSession()` returns `{ result, status, history, error, analyze(request), cancel(), reanalyze(), applyCompareResult(data) }`. `analyze` is stable and aborts the previous run. Fresh import resets compare selection/flow; `applyCompareResult` only accepts the same analysis ID and preserves context.

- [ ] **Step 1: Write failing gate tests.** First begin is current; second begin aborts first, makes it stale, and only second may finish; explicit cancel aborts without marking a newer request stale incorrectly; dispose is idempotent. Test a just-before-success stale attempt cannot call the supplied result applier.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/requestGate.test.ts`; expected missing module.
- [ ] **Step 3: Implement request ownership and session reducer/actions.** Keep sequence/controller refs out of React render state. History updates React only per streamed event or throttled chunk. A cancelled run returns to prior result state without an error banner; malformed response/network error keeps prior city usable and preserves `lastRequest` for retry/reanalyze.
- [ ] **Step 4: Refactor ImportForm to presentation only.** Retain Local/GitHub tabs, trim/validation/spelling/autocomplete, and disable input while busy. Props are `busy`, `error`, and `onSubmit(AnalyzeRequest)`; the session owns progress/history. Delete the embedded `useMutation` and local stage. Do not duplicate Import handlers in header and empty state—both invoke the same session API/form instance policy.
- [ ] **Step 5: Render `AnalysisTracker`.** Task 2’s row models show real completed/current/upcoming states, elapsed wall time measured client-side only as display metadata, current N/total when known, cache-hit/skim terminal notes, and Cancel. `aria-live=polite` is a single concise current-stage label, not the whole changing timeline.
- [ ] **Step 6: Run focused tests.** `pnpm exec vitest run tests/requestGate.test.ts tests/analysisTracker.test.ts tests/progress.test.ts tests/analysisContracts.test.ts && pnpm lint`; PASS.
- [ ] **Step 7: Request owner approval.** Proposed commit: `feat: add cancellable analysis session and progress tracking`.

### Task 7: Replace floating chrome with the responsive workbench

**Files:**
- Create `components/workspace/WorkbenchShell.tsx`, `components/workspace/RepositorySidebar.tsx`, `components/workspace/FileWorkspace.tsx`, `components/workspace/Drawer.tsx`, `tests/workbench.test.ts`
- Rewrite `app/page.tsx`; modify `app/globals.css`, `components/ui/StatsBar.tsx`, `components/ui/FileTree.tsx`, `components/ui/InspectPanel.tsx`

**Interfaces:** `WorkbenchShell` receives the session result/actions and `CityScene` element/factory. Main desktop columns default left 280px/center flexible/right 440px; right can resize 360–560px. Below 1,100px, right is a drawer; below 760px both panels are drawers. No `CityScene` props change.

- [ ] **Step 1: Write failing static workbench tests.** Empty state shows one Import location and metaphor copy; ready state contains explorer/city/file workspace, cached/skim badges and warnings; no duplicate Import buttons; Details shows existing metadata. Use `createElement`/SSR for presentational components, not source assertions.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/workbench.test.ts`; expected missing components/new behavior.
- [ ] **Step 3: Implement shell and sidebar.** Header owns Import/Reanalyze and Repo Guidance actions once. Empty/loading main uses existing `ImportForm`; ready main keeps CityScene central with current CompareBar/world controls/legend positioned in a viewport toolbar/dock without overlaps. Left shows source, short SHA, `fromCache`, `skim`, warning count and existing FileTree.
- [ ] **Step 4: Correct file/tree/theme behavior.** Replace `FileTree`’s outdated local `STATUS_COLORS` with `COMPARE_ACCENTS`, preserving the comment about avoiding Three imports. Details panel accepts `onOpenCode`; linked-file navigation selects/focuses and uses current workspace display state. `StatsBar` keeps four current values/classes and adds optional provenance.
- [ ] **Step 5: Restyle with stable regions rather than absolute overlap.** Define a 60px header, warm paper/surface tokens already in use, CSS grid rows/columns, panel resize handles (pointer + keyboard), minimum hit target 36px desktop/44px touch, code surface `#FBFAF7`, and narrow drawer layouts. Keep `focus-ring`, reduced-motion, light panels, and Geist font tokens.
- [ ] **Step 6: Implement `Drawer` and workspace tabs.** Trap Tab focus inside open modal drawer, focus first heading/control, close on Escape/backdrop only when appropriate, restore trigger focus. Main desktop does not pretend to be modal. `FileWorkspace` defaults Code once Task 8 is available; before then Details is the only functional tab—do not ship an empty placeholder.
- [ ] **Step 7: Split fresh-import and compare result behavior at the page seam.** New analysis success clears selection/demo and compare to static, opens Code-ready workspace/explorer; compare uses `applyCompareResult` only. Guidance modal key changes from only `repoKey` to `analysisId` in Task 10; pass the prop contract now.
- [ ] **Step 8: Run UI tests and gates.** `pnpm exec vitest run tests/workbench.test.ts tests/requestGate.test.ts && pnpm lint && pnpm exec tsc --noEmit --incremental false`; PASS.
- [ ] **Step 9: Request owner approval.** Proposed commit: `feat: replace floating city controls with responsive repository workbench`.

### Task 8: Deliver the shared full-file and guided SourceViewer

**Files:**
- Create `components/ui/useSourceFile.ts`, `components/ui/SourceViewer.tsx`, `tests/sourceViewer.test.ts`
- Modify `components/workspace/FileWorkspace.tsx`, `components/ui/InspectPanel.tsx`, `components/ui/DemoPlayer.tsx`, `components/ui/GuidanceModal.tsx`
- Remove `components/ui/CodePeek.tsx` after no imports remain

**Interfaces:** Full mode props include `{mode:"full",repoKey,analysisId,fileId,functions,onReanalyze}`. Guided mode adds optional `excerpt` and active start/end. `useSourceFile` query keys are `["source-range",analysisId,fileId,start,end]` and `["source-search",analysisId,fileId,query]`; `repoKey` must also participate in transport validation and query key to avoid accidental collision.

- [ ] **Step 1: Write failing range helper and static viewer tests.** Initial chunk 1–400, adjacent-fetch merge with no duplicate line numbers, centered function jump clamped to file edges, gaps rendered as explicit load rows, active range/highlight, zero-line/empty search/loading/stale/oversize/unavailable states. Do not use source-string assertions.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/sourceViewer.test.ts`; expected missing implementation.
- [ ] **Step 3: Implement revision-keyed source hooks.** Use TanStack queries with Infinity only inside one analysis revision, `retry:false`, cancellation through Query lifecycle, prefetch adjacent one chunk at a time, and preserve separate scroll positions per file in a bounded in-memory map. A 409 maps to a dedicated stale UI with Reanalyze; other typed errors retain their explanations.
- [ ] **Step 4: Implement full SourceViewer.** Sticky file breadcrumb/actions, existing `languageOf`/`tokenizeLine` presentation, real 1-based numbers, horizontal overflow without silently truncating source, symbol filter/dropdown, go-to-line, server-backed literal search with previous/next match, exact displayed-range copy and feedback, and explicit unloaded-range rows. Large files fetch 400-line chunks; never mount fake source or claim loaded subsets are complete.
- [ ] **Step 5: Add guided mode and migrate DemoPlayer.** Existing prebuilt excerpts render immediately as a preview with their active range and dimmed context; fetch the same exact range from `/api/source` in parallel and replace preview lines with exact source when it arrives. Before exact source arrives, copy is disabled with “Loading exact source”; if it fails, retain the readable preview and explain that exact copy is unavailable. Reading tours fetch around active lines directly. Smooth auto-scroll only when following an active range and not reduced motion. `Open full file` switches the shared FileWorkspace tab while preserving the guided player.
- [ ] **Step 6: Connect Details/symbol/import navigation.** A symbol row requests its file’s declaration range then selects/focuses it in the city. `ExplainPanel` includes analysis ID in key/body. Delete `CodePeek` imports and file after all guided paths render correctly; there is only one viewer implementation.
- [ ] **Step 7: Run focused and guidance tests.** `pnpm exec vitest run tests/sourceViewer.test.ts tests/sourceApi.test.ts tests/guideFlow.test.ts tests/guidanceUi.test.ts tests/workbench.test.ts && pnpm lint`; PASS.
- [ ] **Step 8: Request owner approval.** Proposed commit: `feat: add revision-aware source workspace and guided code viewer`.

### Task 9: Make compare state context-preserving and explicitly refreshable

**Files:**
- Modify `components/ui/CompareBar.tsx`, `components/workspace/FileWorkspace.tsx`, `app/page.tsx`, `components/ui/useAnalysisSession.ts`, `tests/workbench.test.ts`, `tests/analysisContracts.test.ts`

**Interfaces:** Compare fetch sends `{source:"local",repoKey,analysisId,mode}`. Summary sends `{repoKey,analysisId,mode}`. Query keys include analysis ID; summary keys use resulting `changeSet.changeId`. Workdir re-entry/refesh is not infinitely cached just by mode.

- [ ] **Step 1: Write failing request/state tests.** Two analyses with same repoKey but different IDs produce distinct compare/explanation/guide query keys. Refresh bypasses old workdir analysis, summary body includes analysis ID, and mismatched compare response is rejected. Applying compare keeps `selectedId`, active tab, expanded tree state and guided flow; only fresh import resets them.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/workbench.test.ts tests/analysisContracts.test.ts`; expected missing behavior.
- [ ] **Step 3: Split compare tabs from details.** Tab bar remains under viewport; `DiffSummary` renders through the shared right workspace/drawer rather than an additional floating card. Keep non-git disabled reason and all direct-change counts.
- [ ] **Step 4: Implement revision/change query lifetimes.** Previous-commit responses may stay cached by immutable analysis+mode. Workdir refetches on re-entry/explicit Refresh and uses change ID for summary. Refresh invalidates only that analysis/mode’s queries and latest diff, not unrelated guide/model entries.
- [ ] **Step 5: Verify response freshness and page behavior.** `applyCompareResult` enforces matching analysis ID before replacing result. No selection/tree/demo resets or `handleSuccess` calls occur here. Summary API failures keep compare visuals/counts/source usable.
- [ ] **Step 6: Run focused tests.** `pnpm exec vitest run tests/workbench.test.ts tests/analysisContracts.test.ts tests/workdir.test.ts tests/analysisRevision.test.ts && pnpm exec tsc --noEmit --incremental false`; PASS.
- [ ] **Step 7: Request owner approval.** Proposed commit: `feat: make compare views fresh without losing workspace context`.

### Task 10: Finish guidance revision/focus behavior and documentation

**Files:**
- Modify `components/ui/GuidanceModal.tsx`, `components/ui/GuidanceSections.tsx` only for props/status text/accessibility; update `README.md`, `lib/README.md`, `PROJECT_PLAN.md`, `tests/guidanceUi.test.ts`, `tests/guidanceRoute.test.ts`

**Interfaces:** Guidance receives both repoKey and analysisId. Query/remount keys are analysis-scoped; per-model guide/traces remain independently cached. Model choice localStorage behavior and provider error mapping remain unchanged.

- [ ] **Step 1: Write failing guidance state tests.** Guide probe/generate/workflow/ask payloads carry analysis ID; same repo/new analysis remounts generated guide session and therefore cannot display old generated content; cached server response still works; Code unavailable copy is honest; narration is “AI-generated explanation,” distinct from checked file/range/source text.
- [ ] **Step 2: Run RED.** `pnpm exec vitest run tests/guidanceUi.test.ts tests/guidanceRoute.test.ts`; expected missing new props/keys.
- [ ] **Step 3: Complete guidance migration and dialog accessibility.** Update helper requests/query keys/generated-state ownership and `key={analysisId}`. Reuse the shared dialog focus policy without changing model picker/workflow/ask flows. Ensure focus restoration with guided flow open and Escape first closes top dialog, not the demo underneath.
- [ ] **Step 4: Run guidance/source suites.** `pnpm exec vitest run tests/guidanceUi.test.ts tests/guidanceRoute.test.ts tests/guideFlow.test.ts tests/sourceViewer.test.ts`; PASS.
- [ ] **Step 5: Update documentation to observed implementation.** README describes actual workbench layout, full-file source/search/navigation, progress/cancel/reanalyze/cache/skim badges, Refresh compare and revision-stale source behavior. `lib/README.md` documents `analysis/`, `source/`, explicit skim and new identity keys. `PROJECT_PLAN.md` appends this upgrade with honest verification, not another “project done” claim.
- [ ] **Step 6: Request owner approval.** Proposed commit: `docs: align workbench and analysis guidance with revision-aware flows`.

### Task 11: Full regression, primary-flow observation, and handoff

**Files:** Fix only failures attributable to files owned by this plan. Coordinate with the 3D executor for any failure in their owned files; do not silently change them.

- [ ] **Step 1: Run the complete focused analysis/source suite.** `pnpm exec vitest run tests/analysisContracts.test.ts tests/analysisRevision.test.ts tests/sourceApi.test.ts tests/requestGate.test.ts tests/analysisTracker.test.ts tests/sourceViewer.test.ts tests/workbench.test.ts tests/buildGraph.test.ts tests/progress.test.ts tests/workdir.test.ts tests/snapshot.test.ts tests/guidance.test.ts tests/guidanceRoute.test.ts tests/guidanceUi.test.ts tests/guideGround.test.ts tests/guidePrompts.test.ts tests/guideFlow.test.ts tests/llm.test.ts`; expect PASS.
- [ ] **Step 2: Run all gates.** `pnpm test && pnpm lint && pnpm exec tsc --noEmit --incremental false && pnpm build`; PASS. Record actual test count, which should exceed the 412 baseline, not mask removed suite coverage.
- [ ] **Step 3: Observe cold and cached import in a real browser.** Local fixture import shows honest stages and Cancel; reloading the same state shows snapshot provenance. Start slow request A then B and confirm only B applies. Test a bad path with Retry and no stack trace.
- [ ] **Step 4: Observe source primary/failure paths.** Building and file-tree selection open source; symbols/go-to-line/search/next-match/copy work; large ranges remain scrollable. Edit a file after analysis and verify 409/stale action returns to Reanalyze; leave optional LLM key absent and verify source remains usable.
- [ ] **Step 5: Observe compare/guided paths.** Static → previous/workdir → edit already-modified file → Refresh proves new change state while layout/selection/tree/flow context stays intact. Run workflow and reading tour through shared source display; Open full file and Escape/focus restoration work.
- [ ] **Step 6: Observe layout/accessibility states.** Check 1440×900, 1280×720, and narrow drawer behavior; keyboard Tab/Escape, 200% zoom, reduced motion, day/night with the 3D implementation, no application console errors. Visual 3D profiling belongs to the sibling plan—do not alter its files to “fix” unrelated findings.
- [ ] **Step 7: Confirm pre-existing user changes remain intact.** `git status --short` must still show the original documentation deletions/move only plus changes owned by this plan. Do not restore/delete `docs/legacy/` or alter `.env*`.
- [ ] **Step 8: Request owner approval for the final checkpoint.** Proposed commit: `feat: complete revision-safe repository analysis workbench`.

## Final Coverage Checklist

- [ ] Shared guarded Analyze/Source contracts; no unchecked compare response cast.
- [ ] File-count and LOC skim fallback, explicit skim full mode, honest cache/fallback progress.
- [ ] Explicit analysis and content-derived change identities across API/client/server/persistence.
- [ ] Graph-approved exact source ranges/search, stale-source rejection, readable failures.
- [ ] Cancel/replace/reanalyze and no stale-result application.
- [ ] Responsive workbench replacing floating import/tree/inspector/code cards.
- [ ] Shared full-file/guided source viewer with real navigation and unavailable states.
- [ ] Compare refresh retains context; second workdir edits get new summary identity.
- [ ] Guidance per-model behavior remains, now scoped to analysis revision and accessible dialogs.
- [ ] Current 3D public props/layout are untouched; the sibling 3D plan can execute independently.
- [ ] No unrelated engine/UX additions, new runtime dependencies, or git mutations without approval.

**Deliverable:** A cohesive repository workbench where a user can import or reload a codebase, understand each real analysis stage, inspect exact source alongside the city, refresh comparisons without losing context, and follow AI-guided explanations without stale revisions masquerading as current code.
