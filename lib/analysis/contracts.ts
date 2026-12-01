import type { CityLayout } from "../city/layout";
import type { ChangeSet } from "../diff/apply";
import type { CodeGraph, FileLanguage } from "../types";
import {
  NDJSON_ACCEPT,
  isNdjsonContentType,
  parseNdjsonLine,
  readNdjsonLines,
  type ProgressLine,
} from "../progress";

/** Client-safe HTTP contracts. This module must never import server-only code. */
export type AnalysisMode = "static" | "prev" | "workdir";

export type AnalyzeRequest =
  | { source: "local"; path: string; mode?: AnalysisMode }
  | { source: "github"; repoUrl: string; mode?: AnalysisMode }
  | { source: "local"; repoKey: string; analysisId: string; mode: "prev" | "workdir" };

export type AnalyzeChangeSet = ChangeSet & { changeId: string };

export interface AnalyzeResponse {
  analysisId: string;
  graph: CodeGraph;
  layout: CityLayout;
  warnings: { path: string; message: string }[];
  repoKey: string;
  changeSet?: AnalyzeChangeSet;
  fromCache?: true;
  skim?: true;
}

export interface SourceFileRequest {
  repoKey: string;
  analysisId: string;
  fileId: string;
}

export interface SourceRangeRequest extends SourceFileRequest {
  startLine?: number;
  endLine?: number;
}

export interface SourceSearchRequest extends SourceFileRequest {
  query: string;
}

export interface SourceRangeResponse {
  analysisId: string;
  fileId: string;
  language: FileLanguage;
  startLine: number;
  endLine: number;
  totalLines: number;
  lines: string[];
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface SourceSearchMatch {
  line: number;
  column: number;
  preview: string;
}

export interface SourceSearchResponse {
  analysisId: string;
  fileId: string;
  query: string;
  matches: SourceSearchMatch[];
  matchCount: number;
  hasMore: boolean;
}

export interface ApiErrorResponse {
  error: string;
}

const NODE_STATUSES = new Set(["construction", "fresh", "rubble", "moved", "blast", "foundation"]);
const FILE_LANGUAGES = new Set<FileLanguage>(["typescript", "tsx", "python"]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isRevisionId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegative(value: unknown): value is number {
  return isNumber(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return isNumber(value) && Number.isInteger(value) && value > 0;
}

function isWarning(value: unknown): value is { path: string; message: string } {
  return isRecord(value) && isString(value.path) && isString(value.message);
}

function isSymbolDef(value: unknown): value is CodeGraph["files"][number]["functions"][number] {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isPositiveInteger(value.startLine) &&
    isPositiveInteger(value.endLine) &&
    value.endLine >= value.startLine
  );
}

function isFileNode(value: unknown): value is CodeGraph["files"][number] {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.path) &&
    isNonNegative(value.loc) &&
    Number.isInteger(value.loc) &&
    isString(value.language) &&
    FILE_LANGUAGES.has(value.language as FileLanguage) &&
    Array.isArray(value.functions) &&
    value.functions.every(isSymbolDef) &&
    Array.isArray(value.externalImports) &&
    value.externalImports.every(isString) &&
    Array.isArray(value.unresolvedImports) &&
    value.unresolvedImports.every(isString)
  );
}

function isImportEdge(value: unknown): value is CodeGraph["edges"][number] {
  return (
    isRecord(value) &&
    isString(value.fromId) &&
    isString(value.toId) &&
    (value.symbol === undefined || isString(value.symbol))
  );
}

function isCodeGraph(value: unknown): value is CodeGraph {
  return (
    isRecord(value) &&
    Array.isArray(value.files) &&
    value.files.every(isFileNode) &&
    Array.isArray(value.edges) &&
    value.edges.every(isImportEdge) &&
    (value.headSha === undefined || isString(value.headSha)) &&
    isString(value.repoPath) &&
    (value.source === "local" || value.source === "github")
  );
}

function isBuilding(value: unknown): value is CityLayout["buildings"][number] {
  return (
    isRecord(value) &&
    isString(value.fileId) &&
    isNumber(value.x) &&
    isNumber(value.z) &&
    isNonNegative(value.w) &&
    isNonNegative(value.d) &&
    isNonNegative(value.h)
  );
}

function isDistrict(value: unknown): value is CityLayout["districts"][number] {
  return (
    isRecord(value) &&
    isString(value.path) &&
    isString(value.label) &&
    isNumber(value.x) &&
    isNumber(value.z) &&
    isNonNegative(value.w) &&
    isNonNegative(value.d) &&
    isNonNegative(value.depth) &&
    Number.isInteger(value.depth)
  );
}

function isRoad(value: unknown): value is CityLayout["roads"][number] {
  return (
    isRecord(value) &&
    isString(value.fromId) &&
    isString(value.toId) &&
    Array.isArray(value.points) &&
    value.points.every((point) => isRecord(point) && isNumber(point.x) && isNumber(point.z))
  );
}

function isCityLayout(value: unknown): value is CityLayout {
  return (
    isRecord(value) &&
    Array.isArray(value.buildings) &&
    value.buildings.every(isBuilding) &&
    Array.isArray(value.districts) &&
    value.districts.every(isDistrict) &&
    Array.isArray(value.roads) &&
    value.roads.every(isRoad) &&
    isString(value.repoPath)
  );
}

function isNodeChange(value: unknown): value is ChangeSet["changes"][number] {
  return (
    isRecord(value) &&
    isString(value.fileId) &&
    isString(value.status) &&
    NODE_STATUSES.has(value.status) &&
    (value.oldPath === undefined || isString(value.oldPath))
  );
}

function isChangeSet(value: unknown): value is AnalyzeChangeSet {
  return (
    isRecord(value) &&
    isRevisionId(value.changeId) &&
    isString(value.headSha) &&
    isString(value.baseSha) &&
    Array.isArray(value.changes) &&
    value.changes.every(isNodeChange) &&
    isRecord(value.counts) &&
    isNonNegative(value.counts.modified) &&
    isNonNegative(value.counts.added) &&
    isNonNegative(value.counts.deleted) &&
    isNonNegative(value.counts.renamed) &&
    isNonNegative(value.counts.untracked) &&
    (value.workdirHash === undefined || isString(value.workdirHash))
  );
}

export function isAnalyzeResponse(value: unknown): value is AnalyzeResponse {
  return (
    isRecord(value) &&
    isRevisionId(value.analysisId) &&
    isCodeGraph(value.graph) &&
    isCityLayout(value.layout) &&
    Array.isArray(value.warnings) &&
    value.warnings.every(isWarning) &&
    isString(value.repoKey) &&
    (value.changeSet === undefined || isChangeSet(value.changeSet)) &&
    (value.fromCache === undefined || value.fromCache === true) &&
    (value.skim === undefined || value.skim === true)
  );
}

export function isSourceFileRequest(value: unknown): value is SourceFileRequest {
  return (
    isRecord(value) &&
    isString(value.repoKey) && value.repoKey.length > 0 && value.repoKey.length <= 2048 &&
    isRevisionId(value.analysisId) &&
    isString(value.fileId) && value.fileId.length > 0 && value.fileId.length <= 1024
  );
}

export function isSourceRangeRequest(value: unknown): value is SourceRangeRequest {
  if (!isSourceFileRequest(value)) return false;
  const candidate = value as SourceRangeRequest;
  if (candidate.startLine !== undefined && !isPositiveInteger(candidate.startLine)) return false;
  if (candidate.endLine !== undefined && !isPositiveInteger(candidate.endLine)) return false;
  const start = candidate.startLine ?? 1;
  const end = candidate.endLine ?? start + 399;
  return end >= start && end - start < 400;
}

export function isSourceSearchRequest(value: unknown): value is SourceSearchRequest {
  if (!isSourceFileRequest(value)) return false;
  const query = (value as SourceSearchRequest).query;
  return isString(query) && query.trim().length > 0 && query.trim().length <= 200;
}

export function isSourceRangeResponse(value: unknown): value is SourceRangeResponse {
  if (!isRecord(value) || !isRevisionId(value.analysisId) || !isString(value.fileId)) return false;
  if (!isString(value.language) || !FILE_LANGUAGES.has(value.language as FileLanguage)) return false;
  if (!isNonNegative(value.startLine) || !Number.isInteger(value.startLine)) return false;
  if (!isNonNegative(value.endLine) || !Number.isInteger(value.endLine)) return false;
  if (!isNonNegative(value.totalLines) || !Number.isInteger(value.totalLines)) return false;
  if (!Array.isArray(value.lines) || !value.lines.every(isString)) return false;
  if (typeof value.hasPrevious !== "boolean" || typeof value.hasNext !== "boolean") return false;
  if (value.totalLines === 0) {
    return value.startLine === 0 && value.endLine === 0 && value.lines.length === 0 && !value.hasPrevious && !value.hasNext;
  }
  return (
    value.startLine > 0 && value.endLine >= value.startLine && value.endLine <= value.totalLines &&
    value.lines.length === value.endLine - value.startLine + 1 &&
    value.hasPrevious === (value.startLine > 1) && value.hasNext === (value.endLine < value.totalLines)
  );
}

export function isSourceSearchResponse(value: unknown): value is SourceSearchResponse {
  return (
    isRecord(value) && isRevisionId(value.analysisId) && isString(value.fileId) &&
    isString(value.query) && value.query.trim().length > 0 && value.query.trim().length <= 200 &&
    Array.isArray(value.matches) && value.matches.length <= 100 && value.matches.every(isSourceSearchMatch) &&
    isNonNegative(value.matchCount) && Number.isInteger(value.matchCount) &&
    value.matchCount >= value.matches.length && typeof value.hasMore === "boolean" &&
    value.hasMore === (value.matchCount > value.matches.length)
  );
}

function isSourceSearchMatch(value: unknown): value is SourceSearchMatch {
  return (
    isRecord(value) && isPositiveInteger(value.line) && isPositiveInteger(value.column) && isString(value.preview)
  );
}

export function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return isRecord(value) && isString(value.error);
}

/** Plain-JSON analyze boundary shared by import and compare after their atomic migration. */
export async function fetchAnalyzeJson(request: AnalyzeRequest, signal?: AbortSignal): Promise<AnalyzeResponse> {
  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (isRecord(body) && isString(body.error)) throw new Error(body.error);
    throw new Error(`Analysis failed (${response.status})`);
  }
  if (!isAnalyzeResponse(body)) {
    throw new Error("CityCode: the response did not match the expected shape");
  }
  return body;
}

function cancellationError(message: string): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

/** Stream one checked analysis while retaining plain-JSON compatibility. */
export async function fetchAnalyzeStream(
  request: AnalyzeRequest,
  signal?: AbortSignal,
  onProgress?: (event: ProgressLine) => void,
): Promise<AnalyzeResponse> {
  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: NDJSON_ACCEPT },
    body: JSON.stringify(request),
    signal,
  });

  if (response.ok && response.body !== null && isNdjsonContentType(response.headers.get("Content-Type"))) {
    let result: AnalyzeResponse | null = null;
    let resultError: string | null = null;
    for await (const line of readNdjsonLines(response.body)) {
      const event = parseNdjsonLine(line);
      if (event === null) continue;
      if (event.type === "progress") {
        onProgress?.(event);
      } else if (event.type === "error") {
        if (event.cancelled === true) throw cancellationError(event.error);
        throw new Error(event.error);
      } else if (isAnalyzeResponse(event.result)) {
        result = event.result;
      } else {
        resultError = "CityCode: the response did not match the expected shape";
      }
    }
    if (result !== null) return result;
    throw new Error(resultError ?? "Analysis failed — the response stream ended without a result");
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (isRecord(body) && isString(body.error)) throw new Error(body.error);
    throw new Error(`Analysis failed (${response.status})`);
  }
  if (!isAnalyzeResponse(body)) {
    throw new Error("CityCode: the response did not match the expected shape");
  }
  return body;
}
