# `lib/` — core application logic

The modules are arranged by pipeline responsibility. Browser-safe contracts never import server-only filesystem, git, parser, or LLM code.

## `analysis/`

- `contracts.ts` defines and structurally guards analyze/source requests and responses. It also provides checked plain-JSON and NDJSON analyze clients shared by import, compare, and the session hook.
- `identity.ts` derives 64-hex `analysisId` and `changeId` values. Analysis identity covers repository identity, HEAD, source-state fingerprint, explicit full/skim mode, and the analysis-model version. Workdir change identity includes actual diff/untracked content.
- `record.ts` is the server-side revision-record boundary used for cold builds and snapshot rehydration.
- `requestGate.ts` owns monotonically increasing browser request IDs and `AbortController` lifecycle. Only the current non-cancelled request may apply progress or a result.

`repoKey` identifies a repository location; it is not sufficient for derived data. Explanations use analysis/file identity, guides use analysis/model, workflows use analysis/model/workflow, and compare summaries use analysis/change identity.

## `source/`

`reader.ts` resolves source only through a server-held analysis record and an exact graph file ID. Clients never submit filesystem paths. The reader rejects traversal-shaped/unknown IDs, nonregular files, oversized files, unreadable files, and stale local `(size, mtimeMs)` metadata.

Ranges contain at most 400 lines and files at most 600,000 bytes. Literal case-insensitive search reports 1-based JavaScript UTF-16 columns, counts all matching lines, and returns at most 100 detailed matches with `hasMore`. Returned lines preserve their content; because the DTO has no per-line EOL field, client copy joins lines with LF.

## `git/`

- `local.ts` performs deterministic `.ts`/`.tsx`/`.py` discovery, repository detection, and HEAD lookup.
- `url.ts` and `clone.ts` validate GitHub URLs and maintain shallow local clones.
- `diff.ts` reads commit comparisons.
- `workdir.ts` combines staged, unstaged, and untracked changes. Its content identity hashes status, the full tracked patch, and sorted untracked regular-file content, so repeated edits change `changeId` even when porcelain status is unchanged.

## `parser/`

`sitter.ts`, `extract.ts`, and `resolve.ts` implement the existing tree-sitter parser and deterministic import resolution. Supported source remains TypeScript, TSX, and Python; aliases and new languages are outside the current scope.

`buildGraph.ts` returns `{ graph, warnings, skim }` and accepts bounded progress/cancellation options. File-count and LOC overflow both raise `SkimRequiredError`; the analyze pipeline retries in explicit skim mode. Explicit skim does not reapply the incompatible full-parse LOC ceiling. Full constant-only or assignment-only files remain `skim: false`; provenance is never inferred from empty function/edge arrays.

## `progress.ts`

Defines the checked NDJSON contract for `/api/analyze`: cache check, clone/discovery, parsing, skim fallback, layout, save, snapshot load, terminal result, and readable/cancelled errors. Streaming is negotiated with `Accept: application/x-ndjson`; plain JSON remains supported. Processed/total counts appear only when known, and parser cancellation is best-effort between units.

## `city/`

`layout.ts` is the deterministic squarified-treemap boundary. Building position means folder structure, height means LOC, footprint retains its function-count relationship, and compare modes reuse the same layout. Theme modules contain DOM-safe palettes so file trees and scene materials share compare meanings without importing Three.js into DOM bundles.

## `diff/`

Classifies commit/workdir changes into the existing construction, fresh, foundation, rubble, moved, and blast-radius metaphors. Compare decoration never recomputes city layout.

## `llm/` and `guidance/`

Provider clients and prompt builders retain optional-LLM degradation and per-provider behavior. `graphCache.ts` stores current analysis records and revision-scoped derived entries; old revisions cannot satisfy current source, explanation, guide, workflow, or summary requests. Async LLM routes revalidate revision ownership after awaits.

Guidance grounds model-produced file IDs/ranges against the parsed graph, then uses the shared source reader for later reads. Narration is not treated as verified call/data-flow proof. Guide and workflow caches remain model-specific.

## `snapshot/`

Snapshot schema version 3 persists revision-aware graph/layout/provenance and derived guidance under `.citycode-cache/snapshots/`. Older/invalid snapshots are cache misses. File keys remain repository/HEAD based for lookup, while derived entries require the matching `analysisId` or `changeId`. Writes are best-effort and atomic; corrupt reads never prevent a cold rebuild.

## Shared types

`types.ts` defines `CodeGraph`, `FileNode`, `SymbolDef`, and `ImportEdge`. Static and compare views intentionally consume the same graph/layout shape.
