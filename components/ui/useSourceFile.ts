"use client";

import { useCallback, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";

import {
  isApiErrorResponse,
  isSourceRangeResponse,
  isSourceSearchResponse,
  type SourceFileRequest,
  type SourceRangeResponse,
  type SourceSearchResponse,
} from "@/lib/analysis/contracts";

export const SOURCE_CHUNK_SIZE = 400;
const MAX_REMEMBERED_FILES = 32;
const INITIAL_RANGE = { startLine: 1, endLine: SOURCE_CHUNK_SIZE } as const;

export interface LineRange {
  startLine: number;
  endLine: number;
}

export type SourceDisplayRow =
  | { kind: "line"; line: number; text: string }
  | { kind: "gap"; startLine: number; endLine: number };

export class SourceHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "SourceHttpError";
  }
}

export function initialSourceRange(): LineRange {
  return { ...INITIAL_RANGE };
}

export function centeredSourceRange(line: number, totalLines?: number): LineRange {
  if (totalLines === 0) return { startLine: 0, endLine: 0 };
  const target = Math.max(1, Math.floor(Number.isFinite(line) ? line : 1));
  let startLine = Math.max(1, target - 199);
  let endLine = startLine + SOURCE_CHUNK_SIZE - 1;
  if (totalLines !== undefined && endLine > totalLines) {
    endLine = totalLines;
    startLine = Math.max(1, endLine - SOURCE_CHUNK_SIZE + 1);
  }
  return { startLine, endLine };
}

export function adjacentSourceRange(chunk: SourceRangeResponse, direction: "previous" | "next"): LineRange | null {
  if (direction === "previous") {
    if (!chunk.hasPrevious || chunk.startLine <= 1) return null;
    return {
      startLine: Math.max(1, chunk.startLine - SOURCE_CHUNK_SIZE),
      endLine: chunk.startLine - 1,
    };
  }
  if (!chunk.hasNext || chunk.endLine >= chunk.totalLines) return null;
  const startLine = chunk.endLine + 1;
  return {
    startLine,
    endLine: Math.min(chunk.totalLines, startLine + SOURCE_CHUNK_SIZE - 1),
  };
}

export function mergedSourceLines(chunks: readonly SourceRangeResponse[]) {
  const byLine = new Map<number, { kind: "line"; line: number; text: string }>();
  for (const chunk of chunks) {
    chunk.lines.forEach((text, index) => {
      const line = chunk.startLine + index;
      byLine.set(line, { kind: "line", line, text });
    });
  }
  return [...byLine.values()].sort((a, b) => a.line - b.line);
}

export function sourceDisplayRows(chunks: readonly SourceRangeResponse[], totalLines: number): SourceDisplayRow[] {
  const rows: SourceDisplayRow[] = [];
  let cursor = 1;
  for (const line of mergedSourceLines(chunks)) {
    if (line.line > cursor) rows.push({ kind: "gap", startLine: cursor, endLine: line.line - 1 });
    rows.push(line);
    cursor = line.line + 1;
  }
  if (cursor <= totalLines) rows.push({ kind: "gap", startLine: cursor, endLine: totalLines });
  return rows;
}

export function sourceRangeQueryKey(identity: SourceFileRequest, range: LineRange) {
  return [
    "source-range",
    identity.analysisId,
    identity.fileId,
    range.startLine,
    range.endLine,
    identity.repoKey,
  ] as const;
}

export function sourceSearchQueryKey(identity: SourceFileRequest, query: string) {
  return ["source-search", identity.analysisId, identity.fileId, query, identity.repoKey] as const;
}

interface SourceFetchOptions<T> {
  url: string;
  payload: unknown;
  signal?: AbortSignal;
  guard: (value: unknown) => value is T;
  failure: string;
}

async function fetchCheckedSource<T>({ url, payload, signal, guard, failure }: SourceFetchOptions<T>): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new SourceHttpError(
      isApiErrorResponse(body) ? body.error : `${failure} (${response.status})`,
      response.status,
    );
  }
  if (!guard(body)) throw new SourceHttpError(`${failure}: unexpected response shape`, 500);
  return body;
}

export function fetchSourceRange(identity: SourceFileRequest, range: LineRange, signal?: AbortSignal) {
  return fetchCheckedSource<SourceRangeResponse>({
    url: "/api/source",
    payload: { ...identity, ...range },
    signal,
    guard: isSourceRangeResponse,
    failure: "Source request failed",
  });
}

export function fetchSourceSearch(identity: SourceFileRequest, query: string, signal?: AbortSignal) {
  return fetchCheckedSource<SourceSearchResponse>({
    url: "/api/source/search",
    payload: { ...identity, query },
    signal,
    guard: isSourceSearchResponse,
    failure: "Source search failed",
  });
}

export function useSourceFile(identity: SourceFileRequest) {
  const identityKey = `${identity.repoKey}\0${identity.analysisId}\0${identity.fileId}`;
  const [rangeState, setRangeState] = useState<{ key: string; ranges: LineRange[] }>({
    key: identityKey,
    ranges: [INITIAL_RANGE],
  });
  const ranges = useMemo(
    () => rangeState.key === identityKey ? rangeState.ranges : [INITIAL_RANGE],
    [identityKey, rangeState],
  );
  const results = useQueries({
    queries: ranges.map((range) => ({
      queryKey: sourceRangeQueryKey(identity, range),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchSourceRange(identity, range, signal),
      staleTime: Infinity,
      retry: false,
    })),
  });
  const chunks = useMemo(
    () => results.flatMap((result) => result.data === undefined ? [] : [result.data]),
    [results],
  );
  const loadRange = useCallback((range: LineRange) => {
    if (range.startLine <= 0 || range.endLine < range.startLine) return;
    setRangeState((current) => {
      const currentRanges = current.key === identityKey ? current.ranges : ranges;
      if (currentRanges.some((item) => item.startLine === range.startLine && item.endLine === range.endLine)) {
        return { key: identityKey, ranges: currentRanges };
      }
      return { key: identityKey, ranges: [...currentRanges, range] };
    });
  }, [identityKey, ranges]);
  const loadAdjacent = useCallback((chunk: SourceRangeResponse, direction: "previous" | "next") => {
    const range = adjacentSourceRange(chunk, direction);
    if (range !== null) loadRange(range);
  }, [loadRange]);

  return {
    chunks,
    ranges,
    loadRange,
    loadAdjacent,
    isLoading: chunks.length === 0 && results.some((result) => result.isPending),
    error: results.find((result) => result.isError)?.error ?? null,
    totalLines: chunks[0]?.totalLines,
  };
}

export function useSourceSearch(identity: SourceFileRequest, query: string) {
  const normalized = query.trim();
  return useQuery({
    queryKey: sourceSearchQueryKey(identity, normalized),
    queryFn: ({ signal }) => fetchSourceSearch(identity, normalized, signal),
    enabled: normalized.length > 0,
    staleTime: Infinity,
    retry: false,
  });
}

const scrollPositions = new Map<string, number>();

function scrollKey(identity: SourceFileRequest): string {
  return `${identity.repoKey}\0${identity.analysisId}\0${identity.fileId}`;
}

export function rememberSourceScroll(identity: SourceFileRequest, top: number): void {
  const key = scrollKey(identity);
  scrollPositions.delete(key);
  scrollPositions.set(key, Math.max(0, top));
  if (scrollPositions.size > MAX_REMEMBERED_FILES) {
    const oldest = scrollPositions.keys().next().value;
    if (oldest !== undefined) scrollPositions.delete(oldest);
  }
}

export function rememberedSourceScroll(identity: SourceFileRequest): number {
  return scrollPositions.get(scrollKey(identity)) ?? 0;
}
