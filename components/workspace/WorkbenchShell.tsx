"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { Legend } from "@/components/city/Legend";
import { CompareBar, useCompareQueries, type CompareQueries } from "@/components/ui/CompareBar";
import { DemoPlayer } from "@/components/ui/DemoPlayer";
import { ImportForm } from "@/components/ui/ImportForm";
import { StatsBar } from "@/components/ui/StatsBar";
import { ViewControls } from "@/components/ui/ViewControls";
import type { AnalysisSession } from "@/components/ui/useAnalysisSession";
import type { AnalyzeResponse } from "@/lib/analysis/contracts";
import { useFlowStore } from "@/lib/guidance/flowStore";
import { useCityStore } from "@/lib/store";

import { AnalysisTracker } from "./AnalysisTracker";
import { Drawer } from "./Drawer";
import { FileWorkspace } from "./FileWorkspace";
import { RepositorySidebar } from "./RepositorySidebar";

interface WorkbenchShellProps {
  session: AnalysisSession;
  city: ReactNode;
  onOpenGuide: () => void;
  guidanceOpen?: boolean;
}

type WorkbenchStyle = CSSProperties & Record<"--right-width", string>;

/** Namespace sibling keys while preserving revision-owned remount semantics. */
export function analysisRevisionKeys(analysisId: string | null): { workbenchKey: string; guidanceKey: string } {
  const revision = analysisId ?? "empty";
  return { workbenchKey: `workbench:${revision}`, guidanceKey: `guidance:${revision}` };
}

function clampRightWidth(width: number): number {
  return Math.min(560, Math.max(360, width));
}

function WorkbenchHeader({
  session,
  onOpenGuide,
  onOpenFiles,
  onOpenDetails,
  rightCollapsed,
  onToggleDetails,
}: {
  session: AnalysisSession;
  onOpenGuide: () => void;
  onOpenFiles: () => void;
  onOpenDetails: () => void;
  rightCollapsed: boolean;
  onToggleDetails: () => void;
}) {
  const ready = session.result !== null;
  const busy = session.status === "analyzing";
  const status = busy ? "Analyzing" : session.error !== null ? "Needs attention" : ready ? "Ready" : "Local-first";
  return (
    <header className="workbench-header">
      <div className="workbench-identity">
        <span aria-hidden="true" className="workbench-mark">C</span>
        <div>
          <h1>CityCode</h1>
          <p>Repository workbench</p>
        </div>
      </div>
      <div className="workbench-current" title={session.result?.graph.repoPath}>
        <span className={`session-dot ${busy ? "is-active" : ""}`} aria-hidden="true" />
        <span>{session.result?.graph.repoPath.split(/[\\/]/).filter(Boolean).at(-1) ?? "No repository"}</span>
        <span className="workbench-status">{status}</span>
      </div>
      <div className="workbench-actions">
        {ready ? (
          <>
            <button type="button" onClick={onOpenFiles} className="ghost-button focus-ring mobile-panel-trigger">Files</button>
            <button type="button" onClick={onOpenDetails} className="ghost-button focus-ring compact-panel-trigger">Details</button>
            <button type="button" onClick={onToggleDetails} aria-expanded={!rightCollapsed} className="ghost-button focus-ring desktop-panel-trigger">Details</button>
            <button type="button" onClick={session.reanalyze} disabled={busy} className="ghost-button focus-ring">Reanalyze</button>
          </>
        ) : null}
        <button type="button" onClick={onOpenGuide} disabled={!ready} aria-haspopup="dialog" className="pill-button focus-ring">
          Repo Guidance
        </button>
      </div>
    </header>
  );
}

function EmptyWorkbench({ session }: { session: AnalysisSession }) {
  const busy = session.status === "analyzing";
  return (
    <main className="empty-workbench">
      <section className="empty-intro">
        <p className="eyebrow">A legible codebase, at city scale</p>
        <h2>See your codebase as a little town</h2>
        <p>
          Every file becomes a building — height follows lines of code, footprint follows functions,
          folders become districts, and imports become routes between them.
        </p>
        <div className="empty-legend" aria-label="City metaphor">
          <span>Files → buildings</span><span>Folders → districts</span><span>Imports → routes</span>
        </div>
      </section>
      <section aria-label="Import a repository" className="empty-import">
        <div className="empty-import-heading">
          <span className="eyebrow">Start locally</span>
          <span className="empty-import-note">No account. No upload.</span>
        </div>
        <ImportForm busy={busy} error={session.error} onSubmit={session.analyze} />
        {session.request !== null && (busy || session.error !== null || session.history.length > 0) ? (
          <div className="empty-tracker">
            <AnalysisTracker
              request={session.request}
              history={session.history}
              status={session.status}
              result={session.result}
              error={session.error}
              startedAt={session.startedAt}
              onCancel={session.cancel}
              onRetry={session.reanalyze}
            />
          </div>
        ) : null}
      </section>
    </main>
  );
}

function CityViewport({
  result,
  city,
  compare,
  flowActive,
  onOpenGuide,
  guidanceOpen,
}: {
  result: AnalyzeResponse;
  city: ReactNode;
  compare: CompareQueries;
  flowActive: boolean;
  onOpenGuide: () => void;
  guidanceOpen: boolean;
}) {
  const select = useCityStore((state) => state.select);
  const requestFocus = useCityStore((state) => state.requestFocus);
  const targets = useMemo(() => {
    let largest: string | null = null;
    let largestHeight = -1;
    const imports = new Map<string, number>();
    for (const building of result.layout.buildings) {
      if (building.h > largestHeight) {
        largest = building.fileId;
        largestHeight = building.h;
      }
    }
    for (const edge of result.graph.edges) imports.set(edge.toId, (imports.get(edge.toId) ?? 0) + 1);
    const mostImported = [...imports.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    return { largest, mostImported };
  }, [result]);
  const focusFile = (fileId: string | null): void => {
    if (fileId === null) return;
    select(fileId);
    requestFocus(fileId);
  };

  return (
    <main aria-label="City viewport" className="city-viewport">
      <div className="viewport-toolbar">
        <StatsBar
          layout={result.layout}
          fromCache={result.fromCache}
          skim={result.skim}
          source={result.graph.source === "local" ? "Local folder" : "GitHub clone"}
          headSha={result.graph.headSha}
        />
        <ViewControls />
      </div>
      <div className="viewport-canvas">
        {city}
        <Legend />
      </div>
      <div className={flowActive ? "viewport-dock guided-dock" : "viewport-dock"}>
        {flowActive ? (
          <DemoPlayer onOpenGuide={onOpenGuide} keysEnabled={!guidanceOpen} />
        ) : (
          <>
            <CompareBar compare={compare} isGitRepo={result.graph.headSha !== undefined} />
            <div className="dock-chips">
              <button type="button" disabled={targets.largest === null} onClick={() => focusFile(targets.largest)} className="chip focus-ring">Largest file</button>
              <button type="button" disabled={targets.mostImported === null} onClick={() => focusFile(targets.mostImported)} className="chip focus-ring">Most imported</button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export function WorkbenchShell({ session, city, onOpenGuide, guidanceOpen = false }: WorkbenchShellProps) {
  const selectedId = useCityStore((state) => state.selectedId);
  const activeFlow = useFlowStore((state) => state.flow !== null);
  const [rightWidth, setRightWidth] = useState(440);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false);
  const [detailsDrawerOpen, setDetailsDrawerOpen] = useState(false);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const closeFiles = useCallback(() => setFilesDrawerOpen(false), []);
  const closeDetails = useCallback(() => setDetailsDrawerOpen(false), []);
  const result = session.result;
  const compare = useCompareQueries(result, session.applyCompareResult);

  const onResizeStart = (event: PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: rightWidth };
  };
  const onResizeMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = drag.current;
    if (start === null) return;
    setRightWidth(clampRightWidth(start.startWidth + start.startX - event.clientX));
  };
  const onResizeEnd = (event: PointerEvent<HTMLDivElement>): void => {
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onResizeKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setRightWidth((width) => clampRightWidth(width + (event.key === "ArrowLeft" ? 16 : -16)));
  };

  if (result === null) {
    return (
      <div className="workbench-shell">
        <WorkbenchHeader session={session} onOpenGuide={onOpenGuide} onOpenFiles={() => {}} onOpenDetails={() => {}} rightCollapsed={false} onToggleDetails={() => {}} />
        <EmptyWorkbench session={session} />
      </div>
    );
  }

  const gridStyle: WorkbenchStyle = { "--right-width": `${rightWidth}px` };
  return (
    <div className="workbench-shell">
      <WorkbenchHeader
        session={session}
        onOpenGuide={onOpenGuide}
        onOpenFiles={() => setFilesDrawerOpen(true)}
        onOpenDetails={() => setDetailsDrawerOpen(true)}
        rightCollapsed={rightCollapsed}
        onToggleDetails={() => setRightCollapsed((value) => !value)}
      />
      <div className={`workbench-grid ${rightCollapsed ? "right-collapsed" : ""}`} style={gridStyle}>
        <div className="workspace-left"><RepositorySidebar session={session} /></div>
        <CityViewport
          result={result}
          city={city}
          compare={compare}
          flowActive={activeFlow}
          onOpenGuide={onOpenGuide}
          guidanceOpen={guidanceOpen}
        />
        {!rightCollapsed ? (
          <aside className="workspace-right" aria-label="File workspace panel">
            <div
              role="separator"
              aria-label="Resize file workspace"
              aria-orientation="vertical"
              aria-valuemin={360}
              aria-valuemax={560}
              aria-valuenow={rightWidth}
              tabIndex={0}
              onPointerDown={onResizeStart}
              onPointerMove={onResizeMove}
              onPointerUp={onResizeEnd}
              onPointerCancel={onResizeEnd}
              onKeyDown={onResizeKey}
              onDoubleClick={() => setRightWidth(440)}
              className="workspace-resizer focus-ring"
            />
            <FileWorkspace key={result.analysisId} result={result} selectedId={selectedId} compare={compare} onReanalyze={session.reanalyze} />
          </aside>
        ) : null}
      </div>
      <Drawer open={filesDrawerOpen} title="Repository files" onClose={closeFiles}>
        <RepositorySidebar session={session} />
      </Drawer>
      <Drawer open={detailsDrawerOpen} title="File workspace" onClose={closeDetails}>
        <FileWorkspace result={result} selectedId={selectedId} compare={compare} onReanalyze={session.reanalyze} />
      </Drawer>
    </div>
  );
}
