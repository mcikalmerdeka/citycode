# CityCode

CityCode turns a TypeScript/TSX or Python codebase into an interactive 3D city and a revision-safe source workbench. Files become buildings (height = lines of code, footprint = function count), folders become deterministic districts, and imports become dependency routes. Import a local folder or GitHub URL, inspect exact source, compare revisions, and follow optional AI-guided tours.

Local-first and single-user: one Next.js app, no database, no account, and no source upload to a hosted CityCode service. Optional LLM features use the provider configured on your machine.

## Workbench

The application is organized as one cohesive workspace rather than floating cards:

- **Header** — repository/analysis status, Reanalyze, and Repo Guidance.
- **Repository explorer** — source path, short HEAD, cached/skim provenance, real analysis stages, warnings, file search, and the file tree.
- **City viewport** — deterministic city, statistics, world controls, legend, compare controls, and guided player.
- **File workspace** — Code and Details tabs, compare counts/summary, exact source, file metadata, symbols, and explanations.

The right panel resizes from 360–560px with pointer or keyboard controls. Below 1,100px it becomes a drawer; below 760px both repository and file panels become drawers. Dialogs contain and restore keyboard focus, and reduced-motion preferences are respected.

## Analysis and snapshots

- Cold imports report real milestones: cache check, clone/discovery, parsing, optional skim fallback, layout, and save. Parsing percentages appear only when real processed/total counts exist.
- **Cancel** aborts the active browser request. Starting another analysis aborts and supersedes the previous one; only the latest non-cancelled request can apply a result.
- A failed or cancelled reanalysis leaves the prior city usable. **Retry/Reanalyze** uses the latest request.
- Successful states are saved as versioned JSON snapshots under `.citycode-cache/snapshots/` (gitignored). Snapshot hits display cached provenance and skip cloning/parsing.
- `analysisId` identifies the exact source revision and full/skim mode. Source, explanations, guides, workflows, and compare data are scoped to that identity rather than just the repository path.
- `changeId` identifies compare content. Workdir identity includes tracked patch content and untracked-file content, so repeated edits cannot reuse an obsolete summary.

## Source workspace

Select a building or file-tree row and open **Code**:

- Full-file view with real 1-based line numbers, syntax colors, symbol filter/jump, go-to-line, and horizontal scrolling for long lines.
- Literal, case-insensitive server-backed search with previous/next navigation. Detailed results are capped at the first 100 matches and labeled when bounded.
- Source loads in bounded chunks of at most 400 lines. Unloaded gaps are explicit load controls; the viewer never fabricates lines or claims a partial file is complete.
- **Copy loaded lines** copies the exact returned line content. The DTO has no per-line terminator field, so copied lines are joined with LF; BOM, tabs, Unicode, and long-line content otherwise remain intact.
- Files are limited to 600,000 bytes. Empty, unavailable, oversized, unreadable, and stale files have explicit states.
- Editing a local file after analysis produces a stale-source conflict instead of mixing new text with the old graph. Use **Reanalyze** to rebuild the revision.
- Guided workflows and reading tours use this same panel. Grounded excerpts appear as previews while exact source loads; copy remains disabled until exact source arrives. AI narration is labeled separately from graph-checked files/ranges.

**Details** retains path, LOC, language, functions, importers/importees, and the optional per-file AI explanation. Symbol and linked-file rows open the corresponding declaration/file and focus its building.

## Compare modes

The viewport tabs are:

- **Static** — the analyzed source revision.
- **Previous commit** — HEAD vs. HEAD~1.
- **About to commit** — HEAD vs. the staged, unstaged, and untracked working directory.

Compare keeps the same graph/layout and preserves selection, active workspace tab, tree state, source, and guided flow. Direct change counts and city decorations remain usable if the optional LLM summary fails.

**Refresh compare** explicitly recomputes the current analysis/mode and invalidates only its previous change summary. Workdir mode also refetches on re-entry; immutable previous-commit data can remain cached by analysis identity. Non-git folders disable compare tabs with an explanation while static/source views remain available.

## Repo Guidance

Repo Guidance is optional and can use any configured provider model. It includes repository identity, features, workflows, a reading path, and data-flow narration. Guides and traces are cached independently per analysis revision and model.

Workflow and reading-tour narration is **AI-generated explanation**, not a verified call-flow proof. File IDs and line ranges are checked against the parsed graph; exact source is read through the graph-approved source boundary. The shared player supports play/pause, previous/next, timeline jumps, speed, camera follow, and code visibility. **Open full file** moves from guided range view to the shared full-file viewer without stopping playback.

## Large repositories

Repositories above 1,500 source files or 400,000 lines automatically fall back to explicit **skim** mode. Buildings still represent LOC, but function extraction and import edges are omitted. The response and UI carry skim provenance and a warning. A valid full repository with no extracted functions is not mislabeled as skim.

## Prerequisites

- **Node.js 24** (LTS)
- **git** on PATH for GitHub clones and compare modes
- **pnpm 10** (tested package manager)

## Environment

Copy `.env.example` to `.env.local` and configure only the providers you want:

- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`

Both are optional. Without provider keys, import, city rendering, exact source, snapshots, and compare visuals continue to work. Explanations, change summaries, and Repo Guidance show readable provider errors instead of generated content.

## Getting started

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), choose **Local folder** or **GitHub URL**, and select **Build city**.

## Development

```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit --incremental false
pnpm build
```

Project layout:

- `lib/analysis/` — checked DTOs, revision/change identities, records, and request sequencing
- `lib/source/` — graph-approved source reading, bounded ranges, and literal search
- `lib/git/` — local walking, GitHub clone/validation, commit and workdir diffs
- `lib/parser/` — deterministic TypeScript/TSX/Python graph construction and explicit skim fallback
- `lib/city/` — deterministic graph-to-city layout and shared visual palettes
- `lib/diff/` — diff classification and blast-radius calculation
- `lib/llm/` — provider clients, prompts, and revision-scoped caches
- `lib/guidance/` — guide types, grounding, timeline, and playback state
- `lib/snapshot/` — versioned JSON snapshot persistence
- `components/workspace/` — workbench regions, source/details workspace, progress, and drawers
- `components/ui/` — analysis/source hooks, viewer, controls, and guidance UI
