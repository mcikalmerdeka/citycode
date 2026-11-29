"use client";

import { useEffect, useState } from "react";

import type { AnalyzeRequest, AnalyzeResponse } from "@/lib/analysis/contracts";

import type { AnalysisSessionStatus } from "../ui/useAnalysisSession";
import { pipelineRows, ProgressStage, type PipelineStage } from "../ui/ProgressStage";

interface AnalysisTrackerProps {
  request: AnalyzeRequest;
  history: readonly PipelineStage[];
  status: AnalysisSessionStatus;
  result: AnalyzeResponse | null;
  error: string | null;
  startedAt: number | null;
  onCancel: () => void;
  onRetry: () => void;
}

function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function TerminalNotes({ result }: { result: AnalyzeResponse | null }) {
  if (result === null) return null;
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Analysis provenance">
      {result.fromCache === true ? <span className="chip">Loaded from snapshot</span> : null}
      {result.skim === true ? <span className="chip">Summarized analysis</span> : null}
    </div>
  );
}

export function AnalysisTracker({
  request,
  history,
  status,
  result,
  error,
  startedAt,
  onCancel,
  onRetry,
}: AnalysisTrackerProps) {
  const busy = status === "analyzing";
  const settled = status === "ready" && error === null;
  const rows = pipelineRows(request, history, settled);
  const current = rows.find((row) => row.status === "active");
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!busy || startedAt === null) return;
    const update = () => setElapsedMs(Date.now() - startedAt);
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [busy, startedAt]);

  const liveLabel = busy
    ? (current?.label ?? "Preparing analysis")
    : error !== null
      ? "Analysis failed"
      : settled
        ? "Analysis complete"
        : "Analysis idle";

  return (
    <section aria-label="Analysis progress" className="space-y-3">
      <p aria-live="polite" className="sr-only">{liveLabel}</p>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Analysis stages</p>
        {startedAt !== null ? (
          <p className="text-[10px] text-[var(--ink-secondary)]">Elapsed {formatElapsed(elapsedMs)}</p>
        ) : null}
      </div>
      <ol className="space-y-2">
        {rows.map((row) => <li key={row.stage}><ProgressStage row={row} /></li>)}
      </ol>
      {busy ? (
        <button type="button" onClick={onCancel} className="ghost-button focus-ring text-xs">Cancel</button>
      ) : null}
      {error !== null ? (
        <div className="space-y-2">
          <p role="alert" className="text-xs leading-relaxed text-[#C05B4A]">{error}</p>
          <button type="button" onClick={onRetry} className="ghost-button focus-ring text-xs">Retry</button>
        </div>
      ) : null}
      {settled ? <TerminalNotes result={result} /> : null}
    </section>
  );
}
