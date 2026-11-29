"use client";

import type { AnalyzeRequest } from "@/lib/analysis/contracts";
import type { AnalysisStage } from "@/lib/progress";

/** Single client-safe stage-label mapping shared by compact and detailed progress UI. */
export const STAGE_LABELS: Record<AnalysisStage, string> = {
  "checking-cache": "Checking saved analysis",
  cloning: "Cloning repository",
  walking: "Scanning files",
  parsing: "Parsing code",
  skimming: "Building summarized city",
  layout: "Laying out the city",
  saving: "Saving snapshot",
  "loading-snapshot": "Loading saved city",
};

export interface PipelineStage {
  stage: AnalysisStage;
  detail?: string;
  processed?: number;
  total?: number;
}

export type PipelineRowStatus = "complete" | "active" | "upcoming";

export interface PipelineRow extends PipelineStage {
  label: string;
  status: PipelineRowStatus;
  percent?: number;
}

/** Convert real streamed milestones into display rows without inventing completion. */
export function pipelineRows(
  request: AnalyzeRequest,
  history: readonly PipelineStage[],
  settled: boolean,
): PipelineRow[] {
  const plan = stagePlan(request, history);
  const latest = new Map<AnalysisStage, PipelineStage>();
  const visited = new Set<AnalysisStage>();
  for (const event of history) {
    latest.set(event.stage, event);
    visited.add(event.stage);
  }

  const currentStage = history.at(-1)?.stage;
  const currentIndex = currentStage === undefined ? 0 : Math.max(0, plan.indexOf(currentStage));
  return plan.flatMap((stage, index) => {
    if (settled && !visited.has(stage)) return [];
    const event = latest.get(stage) ?? { stage };
    const status: PipelineRowStatus = settled ? "complete" : index < currentIndex ? "complete" : index === currentIndex ? "active" : "upcoming";
    const percent = stage === "parsing" && event.processed !== undefined && event.total !== undefined && event.total > 0
      ? Math.floor((event.processed / event.total) * 100)
      : undefined;
    return [{ ...event, label: STAGE_LABELS[stage], status, ...(percent !== undefined ? { percent } : {}) }];
  });
}

function stagePlan(request: AnalyzeRequest, history: readonly PipelineStage[]): AnalysisStage[] {
  if (history.some((event) => event.stage === "loading-snapshot")) {
    return ["checking-cache", "loading-snapshot"];
  }
  const plan: AnalysisStage[] = ["checking-cache"];
  if (request.source === "github") plan.push("cloning");
  plan.push("walking", "parsing");
  if (history.some((event) => event.stage === "skimming")) plan.push("skimming");
  plan.push("layout", "saving");
  return plan;
}

export function ProgressStage({ row }: { row: PipelineRow }) {
  const marker = row.status === "complete" ? "✓" : row.status === "active" ? "●" : "○";
  return (
    <div className="flex items-start gap-2" data-status={row.status}>
      <span
        aria-hidden="true"
        className={`mt-1 w-3 text-center text-[10px] ${row.status === "active" ? "animate-pulse text-[var(--accent)]" : "text-[var(--ink-secondary)]"}`}
      >
        {marker}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs ${row.status === "upcoming" ? "text-[var(--ink-secondary)] opacity-60" : "text-[var(--ink)]"}`}>
          {row.label}
          <span className="sr-only"> — {row.status}</span>
        </p>
        <p className="mt-0.5 text-[10px] text-[var(--ink-secondary)]">
          {row.detail ? <span>{row.detail} · </span> : null}
          {row.processed !== undefined && row.total !== undefined ? (
            <span>{row.processed}/{row.total} files{row.percent !== undefined ? ` · ${row.percent}%` : ""}</span>
          ) : null}
        </p>
      </div>
    </div>
  );
}
