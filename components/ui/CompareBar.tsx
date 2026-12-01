"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAnalyzeJson, isRecord, type AnalyzeResponse } from "@/lib/analysis/contracts";
import type { ChangeSet } from "@/lib/diff/apply";
import { useCityStore, type CompareMode } from "@/lib/store";

export type ActiveCompareMode = Exclude<CompareMode, "static">;

const MODES: Array<[CompareMode, string, string]> = [
  ["static", "Static", "as the code sits now"],
  ["prev", "Previous commit", "HEAD vs. HEAD~1"],
  ["workdir", "About to commit", "HEAD vs. working directory — staged, unstaged and untracked"],
];

interface SummaryResponse {
  summary: string;
  cached: boolean;
}

interface CompareIdentity {
  repoKey: string;
  analysisId: string;
  mode: ActiveCompareMode;
}

export interface UseQueryResultLike<T> {
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  data?: T;
}

export interface CompareQueries {
  mode: CompareMode;
  changeQuery: UseQueryResultLike<AnalyzeResponse> & { isFetching: boolean };
  summaryQuery: UseQueryResultLike<SummaryResponse>;
  refresh: () => Promise<void>;
}

export function compareAnalysisQueryKey(identity: CompareIdentity) {
  return ["compare-analysis", identity.analysisId, identity.mode, identity.repoKey] as const;
}

export function compareSummaryQueryKey(identity: CompareIdentity, changeId: string) {
  return ["compare-summary", identity.analysisId, identity.mode, changeId, identity.repoKey] as const;
}

export function compareCachePolicy(mode: CompareMode): { staleTime: number; refetchOnMount: false | "always" } {
  return mode === "workdir"
    ? { staleTime: 0, refetchOnMount: "always" }
    : { staleTime: Number.POSITIVE_INFINITY, refetchOnMount: false };
}

export async function fetchSummary(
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

export function useCompareQueries(
  result: AnalyzeResponse | null,
  onCompareResult: (data: AnalyzeResponse) => void,
): CompareQueries {
  const queryClient = useQueryClient();
  const compareMode = useCityStore((state) => state.compareMode);
  const repoKey = result?.repoKey ?? "";
  const analysisId = result?.analysisId ?? "";
  const mode = compareMode as ActiveCompareMode;
  const active = result !== null && compareMode !== "static";
  const identity: CompareIdentity = { repoKey, analysisId, mode };
  const cache = compareCachePolicy(compareMode);
  const changeQuery = useQuery({
    queryKey: compareAnalysisQueryKey(identity),
    queryFn: ({ signal }) => fetchAnalyzeJson({ source: "local", mode, repoKey, analysisId }, signal),
    enabled: active && result.graph.headSha !== undefined,
    staleTime: cache.staleTime,
    refetchOnMount: cache.refetchOnMount,
    retry: false,
  });

  useEffect(() => {
    if (active && changeQuery.data?.analysisId === analysisId && changeQuery.data.changeSet !== undefined) {
      onCompareResult(changeQuery.data);
    }
  }, [active, analysisId, changeQuery.data, onCompareResult]);

  const changeId = changeQuery.data?.analysisId === analysisId
    ? (changeQuery.data.changeSet?.changeId ?? "")
    : "";
  const summaryQuery = useQuery({
    queryKey: compareSummaryQueryKey(identity, changeId),
    queryFn: ({ signal }) => fetchSummary({ repoKey, analysisId, changeId }, mode, signal),
    enabled: active && changeId.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  const refresh = async (): Promise<void> => {
    if (!active) return;
    if (changeId.length > 0) {
      queryClient.removeQueries({ queryKey: compareSummaryQueryKey(identity, changeId), exact: true });
    }
    await changeQuery.refetch();
  };

  return { mode: compareMode, changeQuery, summaryQuery, refresh };
}

export function CompareBar({ compare, isGitRepo }: { compare: CompareQueries; isGitRepo: boolean }) {
  const setCompareMode = useCityStore((state) => state.setCompareMode);
  const active = compare.mode !== "static";
  return (
    <div className="compare-controls">
      <div role="tablist" aria-label="Compare view mode" className="pill flex gap-1 p-1">
        {MODES.map(([value, label, hint]) => {
          const disabled = value !== "static" && !isGitRepo;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              title={disabled ? "not a git repository — compare modes need git history" : hint}
              aria-selected={compare.mode === value}
              disabled={disabled}
              onClick={() => setCompareMode(value)}
              className="focus-ring flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors text-[var(--ink-secondary)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[var(--ink-secondary)] aria-selected:bg-[var(--accent)] aria-selected:text-[var(--accent-ink)]"
            >{label}</button>
          );
        })}
      </div>
      {active ? (
        <button
          type="button"
          onClick={() => void compare.refresh()}
          disabled={compare.changeQuery.isFetching}
          className="ghost-button focus-ring compare-refresh"
        >{compare.changeQuery.isFetching ? "Refreshing…" : "Refresh compare"}</button>
      ) : null}
    </div>
  );
}

export function CompareDetails({
  mode,
  changeQuery,
  summaryQuery,
}: {
  mode: ActiveCompareMode;
  changeQuery: UseQueryResultLike<AnalyzeResponse>;
  summaryQuery: UseQueryResultLike<SummaryResponse>;
}) {
  if (changeQuery.isPending) {
    return <p className="compare-detail-state">{mode === "workdir" ? "Comparing the working directory…" : "Comparing with the previous commit…"}</p>;
  }
  if (changeQuery.isError || changeQuery.data === undefined) {
    return <p role="alert" className="compare-detail-error">{changeQuery.error?.message ?? "Compare unavailable"}</p>;
  }
  const changeSet: ChangeSet | undefined = changeQuery.data.changeSet;
  if (changeSet === undefined) return <p className="compare-detail-state">No change data in this analysis.</p>;
  const parts: string[] = [];
  if (changeSet.counts.modified > 0) parts.push(`${changeSet.counts.modified} modified`);
  if (changeSet.counts.added > 0) parts.push(`${changeSet.counts.added} added`);
  if (changeSet.counts.untracked > 0) parts.push(`${changeSet.counts.untracked} untracked`);
  if (changeSet.counts.deleted > 0) parts.push(`${changeSet.counts.deleted} deleted`);
  if (changeSet.counts.renamed > 0) parts.push(`${changeSet.counts.renamed} renamed`);

  return (
    <section aria-label="Compare details" className="compare-workspace-details">
      <p className="eyebrow">{mode === "prev" ? "HEAD vs. HEAD~1" : "HEAD vs. working directory"}</p>
      <p className="compare-counts">{parts.length > 0 ? parts.join(" · ") : "Clean — nothing to commit"}</p>
      <div className="compare-summary">
        {summaryQuery.isPending ? (
          <p>Summarizing the changes…</p>
        ) : summaryQuery.isError ? (
          <p role="alert" className="compare-detail-error">{summaryQuery.error?.message}</p>
        ) : summaryQuery.data ? (
          <p>{summaryQuery.data.summary}{summaryQuery.data.cached ? <span className="compare-cached"> (cached)</span> : null}</p>
        ) : null}
      </div>
    </section>
  );
}
