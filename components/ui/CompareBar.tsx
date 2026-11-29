"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchAnalyzeJson, isRecord, type AnalyzeResponse } from "@/lib/analysis/contracts";
import type { ChangeSet } from "@/lib/diff/apply";
import { useCityStore, type CompareMode } from "@/lib/store";

type ActiveCompareMode = Exclude<CompareMode, "static">;

const MODES: Array<[CompareMode, string, string]> = [
  ["static", "Static", "as the code sits now"],
  ["prev", "Previous commit", "HEAD vs. HEAD~1"],
  ["workdir", "About to commit", "HEAD vs. working directory — staged, unstaged and untracked"],
];

interface SummaryResponse {
  summary: string;
  cached: boolean;
}

async function fetchSummary(
  identity: { repoKey: string; analysisId: string; changeId: string },
  mode: ActiveCompareMode,
  signal?: AbortSignal,
): Promise<SummaryResponse> {
  const response = await fetch("/api/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...identity, mode }),
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (
    response.ok && isRecord(body) &&
    typeof body.summary === "string" && typeof body.cached === "boolean"
  ) {
    return { summary: body.summary, cached: body.cached };
  }
  if (isRecord(body) && typeof body.error === "string") throw new Error(body.error);
  throw new Error(`Change summary failed (${response.status})`);
}

export function CompareBar({
  repoKey,
  analysisId,
  isGitRepo,
  onCompareResult,
}: {
  repoKey: string;
  analysisId: string;
  isGitRepo: boolean;
  onCompareResult: (data: AnalyzeResponse) => void;
}) {
  const compareMode = useCityStore((state) => state.compareMode);
  const setCompareMode = useCityStore((state) => state.setCompareMode);
  const active = compareMode !== "static";
  const changeQuery = useQuery({
    queryKey: ["compare-analysis", analysisId, compareMode],
    queryFn: ({ signal }) => fetchAnalyzeJson(
      { source: "local", mode: compareMode as ActiveCompareMode, repoKey, analysisId },
      signal,
    ),
    enabled: active && isGitRepo,
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    if (changeQuery.data?.analysisId === analysisId && changeQuery.data.changeSet !== undefined) {
      onCompareResult(changeQuery.data);
    }
  }, [analysisId, changeQuery.data, onCompareResult]);

  const changeId = changeQuery.data?.changeSet?.changeId ?? "";
  const summaryQuery = useQuery({
    queryKey: ["compare-summary", analysisId, changeId],
    queryFn: ({ signal }) => fetchSummary(
      { repoKey, analysisId, changeId },
      compareMode as ActiveCompareMode,
      signal,
    ),
    enabled: active && changeId.length > 0,
    staleTime: Infinity,
    retry: false,
  });

  return (
    <div className="flex w-[26rem] max-w-full flex-col gap-2">
      {active && (
        <div className="panel p-3">
          {compareMode === "prev" ? <p className="eyebrow">HEAD vs. HEAD~1</p> : <p className="eyebrow">HEAD vs. working directory</p>}
          <DiffSummary
            mode={compareMode as ActiveCompareMode}
            changeQuery={changeQuery}
            summaryQuery={summaryQuery}
          />
        </div>
      )}
      <div role="tablist" aria-label="Compare view mode" className="pill flex gap-1 p-1">
        {MODES.map(([value, label, hint]) => {
          const disabled = value !== "static" && !isGitRepo;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              title={disabled ? "not a git repository — compare modes need git history" : hint}
              aria-selected={compareMode === value}
              disabled={disabled}
              onClick={() => setCompareMode(value)}
              className="focus-ring flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors text-[var(--ink-secondary)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[var(--ink-secondary)] aria-selected:bg-[var(--accent)] aria-selected:text-[var(--accent-ink)]"
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type UseQueryResultLike<T> = {
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  data?: T;
};

function DiffSummary({
  mode,
  changeQuery,
  summaryQuery,
}: {
  mode: ActiveCompareMode;
  changeQuery: UseQueryResultLike<AnalyzeResponse>;
  summaryQuery: UseQueryResultLike<SummaryResponse>;
}) {
  if (changeQuery.isPending) {
    return <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">
      {mode === "workdir" ? "comparing the working directory…" : "comparing with the previous commit…"}
    </p>;
  }
  if (changeQuery.isError || changeQuery.data === undefined) {
    return <p role="alert" className="mt-1 text-[11px] leading-relaxed text-[#C05B4A]">
      {changeQuery.error?.message ?? "Compare unavailable"}
    </p>;
  }
  const changeSet: ChangeSet | undefined = changeQuery.data.changeSet;
  if (changeSet === undefined) {
    return <p className="mt-1 text-[11px] text-[var(--ink-secondary)]">no change data in this analysis</p>;
  }
  const parts: string[] = [];
  if (changeSet.counts.modified > 0) parts.push(`${changeSet.counts.modified} modified`);
  if (changeSet.counts.added > 0) parts.push(`${changeSet.counts.added} added`);
  if (changeSet.counts.untracked > 0) parts.push(`${changeSet.counts.untracked} untracked`);
  if (changeSet.counts.deleted > 0) parts.push(`${changeSet.counts.deleted} deleted`);
  if (changeSet.counts.renamed > 0) parts.push(`${changeSet.counts.renamed} renamed`);

  return (
    <div>
      <p className="mt-2 font-mono text-[10px] text-[var(--ink-secondary)]">
        {parts.length > 0 ? parts.join(" · ") : "clean — nothing to commit"}
      </p>
      <div className="mt-2">
        {summaryQuery.isPending ? (
          <p className="text-[11px] text-[var(--ink-secondary)]">summarizing the changes…</p>
        ) : summaryQuery.isError ? (
          <p role="alert" className="text-[11px] leading-relaxed text-[#C05B4A]">{summaryQuery.error?.message}</p>
        ) : summaryQuery.data ? (
          <p className="text-[11px] leading-relaxed text-[var(--ink)]">
            {summaryQuery.data.summary}
            {summaryQuery.data.cached ? <span className="ml-1.5 text-[var(--ink-secondary)]">(cached)</span> : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
