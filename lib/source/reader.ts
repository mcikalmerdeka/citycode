import { lstat, readFile } from "node:fs/promises";
import path from "node:path";

import type { SourceRangeResponse, SourceSearchResponse } from "../analysis/contracts";
import type { AnalysisRecord } from "../analysis/record";
import { splitLines } from "../guidance/ground";
import type { CodeGraph } from "../types";

export const MAX_SOURCE_BYTES = 600_000;

export interface ExpectedSourceStats {
  size: number;
  mtimeMs: number;
}

export type SourceReadErrorCode =
  | "unknown-file"
  | "invalid-file"
  | "stale-source"
  | "source-too-large"
  | "unreadable-source"
  | "invalid-request";

export class SourceReadError extends Error {
  readonly code: SourceReadErrorCode;
  readonly status: 400 | 409 | 413 | 422;

  constructor(code: SourceReadErrorCode, status: 400 | 409 | 413 | 422, message: string) {
    super(message);
    this.name = "SourceReadError";
    this.code = code;
    this.status = status;
  }
}

/** Read one exact graph-owned file without accepting a caller filesystem path. */
export async function readGraphSource(
  graph: CodeGraph,
  fileId: string,
  expectedStats?: Record<string, ExpectedSourceStats>,
): Promise<string> {
  const absolute = graphApprovedPath(graph, fileId);
  const expected = expectedStats?.[fileId];
  try {
    const before = await lstat(absolute);
    assertRegularAndSized(before);
    assertExpectedStats(before, expected);
    const contents = await readFile(absolute, "utf8");
    const after = await lstat(absolute);
    assertRegularAndSized(after);
    assertExpectedStats(after, expected);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
      throw new SourceReadError("stale-source", 409, "CityCode: source changed during the read — reanalyze");
    }
    return contents;
  } catch (error) {
    if (error instanceof SourceReadError) throw error;
    throw new SourceReadError("unreadable-source", 422, "CityCode: source file could not be read");
  }
}

function graphApprovedPath(graph: CodeGraph, fileId: string): string {
  if (!graph.files.some((file) => file.id === fileId)) {
    throw new SourceReadError("unknown-file", 400, "CityCode: unknown fileId for this analysis");
  }
  const segments = fileId.split("/");
  if (
    fileId.length === 0 ||
    fileId.includes("\\") ||
    fileId.includes("\u0000") ||
    /%2f|%5c/i.test(fileId) ||
    path.posix.isAbsolute(fileId) ||
    path.win32.isAbsolute(fileId) ||
    segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")
  ) {
    throw new SourceReadError("invalid-file", 400, "CityCode: invalid fileId for this analysis");
  }
  const root = path.resolve(graph.repoPath);
  const absolute = path.resolve(root, ...segments);
  const relative = path.relative(root, absolute);
  if (relative.length === 0 || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new SourceReadError("invalid-file", 400, "CityCode: invalid fileId for this analysis");
  }
  return absolute;
}

function assertRegularAndSized(stats: { isFile(): boolean; size: number; mtimeMs: number }): void {
  if (!stats.isFile()) {
    throw new SourceReadError("unreadable-source", 422, "CityCode: source is not a regular file");
  }
  if (stats.size > MAX_SOURCE_BYTES) {
    throw new SourceReadError("source-too-large", 413, "CityCode: source file exceeds the 600,000-byte limit");
  }
}

function assertExpectedStats(
  stats: { size: number; mtimeMs: number },
  expected: ExpectedSourceStats | undefined,
): void {
  if (expected !== undefined && (stats.size !== expected.size || stats.mtimeMs !== expected.mtimeMs)) {
    throw new SourceReadError("stale-source", 409, "CityCode: source changed since this analysis — reanalyze");
  }
}

/** Read an inclusive bounded range; line strings are exact, without terminators. */
export async function readSourceRange(
  analysis: AnalysisRecord,
  fileId: string,
  startLine = 1,
  endLine = startLine + 399,
): Promise<SourceRangeResponse> {
  const contents = await readGraphSource(analysis.graph, fileId, analysis.fileStats);
  const file = analysis.graph.files.find((candidate) => candidate.id === fileId);
  if (file === undefined) throw new SourceReadError("unknown-file", 400, "CityCode: unknown fileId");
  const lines = splitLines(contents);
  const totalLines = lines.length;
  if (totalLines === 0) {
    return {
      analysisId: analysis.analysisId,
      fileId,
      language: file.language,
      startLine: 0,
      endLine: 0,
      totalLines,
      lines: [],
      hasPrevious: false,
      hasNext: false,
    };
  }
  if (startLine > totalLines) {
    throw new SourceReadError("invalid-request", 400, "CityCode: startLine exceeds the file's total lines");
  }
  const end = Math.min(endLine, totalLines);
  return {
    analysisId: analysis.analysisId,
    fileId,
    language: file.language,
    startLine,
    endLine: end,
    totalLines,
    lines: lines.slice(startLine - 1, end),
    hasPrevious: startLine > 1,
    hasNext: end < totalLines,
  };
}

/** Literal case-insensitive search, one detailed match per matching line. */
export async function searchGraphSource(
  analysis: AnalysisRecord,
  fileId: string,
  rawQuery: string,
): Promise<SourceSearchResponse> {
  const query = rawQuery.trim();
  const contents = await readGraphSource(analysis.graph, fileId, analysis.fileStats);
  const matches: SourceSearchResponse["matches"] = [];
  let matchCount = 0;
  for (const [index, line] of splitLines(contents).entries()) {
    const column = literalMatchColumn(line, query);
    if (column < 0) continue;
    matchCount += 1;
    if (matches.length < 100) {
      matches.push({
        line: index + 1,
        column: column + 1,
        preview: line.length > 240 ? `${line.slice(0, 239)}…` : line,
      });
    }
  }
  return {
    analysisId: analysis.analysisId,
    fileId,
    query,
    matches,
    matchCount,
    hasMore: matchCount > matches.length,
  };
}

/** Return a zero-based UTF-16 index without letting case folding shift columns. */
export function literalMatchColumn(line: string, query: string): number {
  const foldedLine = line.toLowerCase();
  const foldedQuery = query.toLowerCase();
  if (foldedLine.length === line.length && foldedQuery.length === query.length) {
    return foldedLine.indexOf(foldedQuery);
  }
  for (let index = 0; index + query.length <= line.length; index += 1) {
    if (line.slice(index, index + query.length).toLowerCase() === foldedQuery) return index;
  }
  return -1;
}
