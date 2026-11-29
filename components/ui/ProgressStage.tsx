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

export function ProgressStage({ stage }: { stage: PipelineStage | null }) {
  if (stage === null) return null;
  return (
    <div className="flex items-center gap-1.5" aria-live="polite">
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--ink-secondary)]"
      />
      <p className="eyebrow">
        {STAGE_LABELS[stage.stage]}
        {stage.detail ? <span className="opacity-70"> — {stage.detail}</span> : null}
        {stage.processed !== undefined && stage.total !== undefined ? (
          <span className="opacity-70"> — {stage.processed}/{stage.total} files</span>
        ) : null}
      </p>
    </div>
  );
}
