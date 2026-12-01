import path from "node:path";

import type { AnalyzeChangeSet } from "@/lib/analysis/contracts";
import { computeCommitChangeId, computeWorkdirChangeId } from "@/lib/analysis/identity";
import {
  analysisRecordFromSnapshot,
  createAnalysisRecord,
  snapshotFromAnalysis,
  toAnalyzeResponse,
  type AnalysisRecord,
} from "@/lib/analysis/record";
import { computeCityLayout, type CityLayout } from "@/lib/city/layout";
import { applyCommitDiff, applyWorkdirDiff } from "@/lib/diff/apply";
import { clonePathFor, cloneRepo, readCloneHeadSha, resolveRemoteHead } from "@/lib/git/clone";
import { diffCommits, type CommitDiff } from "@/lib/git/diff";
import { getRepoInfo } from "@/lib/git/local";
import { parseGitHubUrl } from "@/lib/git/url";
import { workdirDiff, type WorkdirDiff } from "@/lib/git/workdir";
import {
  getStoredAnalysis,
  storeAnalysis,
  storeCommitDiff,
  storeWorkdirDiff,
} from "@/lib/llm/graphCache";
import {
  buildGraph,
  SkimRequiredError,
  type BuildGraphOptions,
  type BuildGraphResult,
} from "@/lib/parser/buildGraph";
import type { AnalysisStage } from "@/lib/progress";
import { computeRepoKey } from "@/lib/repoKey";
import { localWalkFingerprint } from "@/lib/snapshot/fingerprint";
import { loadSnapshot } from "@/lib/snapshot/load";
import { saveSnapshot } from "@/lib/snapshot/save";

export interface PipelineResult {
  status: 200 | 400;
  body: unknown;
}

export interface ParserUnitProgress {
  processed: number;
  total: number;
}

export type Notify = ((stage: AnalysisStage, detail?: string, progress?: ParserUnitProgress) => void) | undefined;

export interface AnalyzePipelineTestOptions {
  /** Server-test-only thresholds; never accepted from request JSON. */
  buildOptions?: Pick<BuildGraphOptions, "maxParseFiles" | "maxTotalLoc">;
}

type AnalyzeGraph = BuildGraphResult["graph"];

interface BuiltAnalysis {
  graph: AnalyzeGraph;
  layout: CityLayout;
  warnings: BuildGraphResult["warnings"];
  skim: boolean;
}

interface DiffResult {
  changeSet: AnalyzeChangeSet;
  diff?: CommitDiff;
  workdirDiff?: WorkdirDiff;
}

/** Execute one analysis while HTTP negotiation remains in route.ts. */
export async function runAnalyzePipeline(
  record: Record<string, unknown>,
  notify: Notify,
  signal: AbortSignal,
  testOptions?: AnalyzePipelineTestOptions,
): Promise<PipelineResult> {
  const { source, path: inputPath, repoUrl, repoKey, analysisId, mode } = record;
  const emit = (stage: AnalysisStage, detail?: string, progress?: ParserUnitProgress): void => {
    notify?.(stage, detail, progress);
  };
  const compare = mode === "prev" || mode === "workdir";
  emit("checking-cache");

  try {
    signal.throwIfAborted();
    const diffAndClassify = async (analysis: AnalysisRecord): Promise<DiffResult> => {
      const { graph } = analysis;
      if (mode === "workdir") {
        const wd = await workdirDiff(graph.repoPath);
        signal.throwIfAborted();
        const changeSet = applyWorkdirDiff(graph, wd);
        return {
          changeSet: { ...changeSet, changeId: computeWorkdirChangeId(analysis.analysisId, wd.workdirHash) },
          workdirDiff: wd,
        };
      }
      const diff = await diffCommits(graph.repoPath);
      signal.throwIfAborted();
      const changeSet = applyCommitDiff(graph, diff);
      return {
        changeSet: { ...changeSet, changeId: computeCommitChangeId(analysis.analysisId, diff) },
        diff,
      };
    };

    if (compare && typeof repoKey === "string" && typeof analysisId === "string") {
      const reused = getStoredAnalysis(repoKey, analysisId);
      if (reused !== undefined) {
        const { changeSet, diff, workdirDiff: wd } = await diffAndClassify(reused);
        if (wd !== undefined) storeWorkdirDiff(reused.analysisId, wd);
        if (diff !== undefined) storeCommitDiff(reused.analysisId, diff);
        signal.throwIfAborted();
        return { status: 200, body: toAnalyzeResponse(reused, { changeSet }) };
      }
    }

    const snapHit = await trySnapshot({
      source,
      path: inputPath,
      repoUrl,
      compare,
      notify,
      signal,
      diffAndClassify,
    });
    signal.throwIfAborted();
    if (snapHit !== null) return snapHit;

    const built = await ingestAndBuild(
      { source, path: inputPath, repoUrl },
      emit,
      signal,
      testOptions?.buildOptions,
    );
    signal.throwIfAborted();
    const analysis = createAnalysisRecord(built);
    storeAnalysis(analysis);

    let changeSet: AnalyzeChangeSet | undefined;
    if (compare) {
      const result = await diffAndClassify(analysis);
      changeSet = result.changeSet;
      if (result.diff !== undefined) storeCommitDiff(analysis.analysisId, result.diff);
      if (result.workdirDiff !== undefined) storeWorkdirDiff(analysis.analysisId, result.workdirDiff);
    }
    signal.throwIfAborted();
    emit("saving");
    saveAnalysisSnapshot(analysis);
    signal.throwIfAborted();
    return { status: 200, body: toAnalyzeResponse(analysis, { changeSet }) };
  } catch (error) {
    return pipelineError(error, signal);
  }
}

async function ingestAndBuild(
  request: { source?: unknown; path?: unknown; repoUrl?: unknown },
  emit: (stage: AnalysisStage, detail?: string, progress?: ParserUnitProgress) => void,
  signal: AbortSignal,
  buildOptions: AnalyzePipelineTestOptions["buildOptions"],
): Promise<BuiltAnalysis> {
  const { source, path: inputPath, repoUrl } = request;
  const tryBuilt = async (root: string, sourceName: "local" | "github"): Promise<BuildGraphResult> => {
    try {
      return await buildGraph(root, sourceName, {
        ...buildOptions,
        signal,
        onProgress: graphMilestoneToStage(emit, "parsing"),
      });
    } catch (error) {
      if (!(error instanceof SkimRequiredError)) throw error;
      signal.throwIfAborted();
      emit("skimming");
      return buildGraph(root, sourceName, {
        ...buildOptions,
        skim: true,
        signal,
        onProgress: graphMilestoneToStage(emit, "skimming"),
      });
    }
  };

  let builtResult: BuildGraphResult;
  if (source === "local") {
    if (typeof inputPath !== "string" || inputPath.trim().length === 0) {
      throw new Error("CityCode: missing required field: path");
    }
    emit("walking");
    builtResult = await tryBuilt(inputPath.trim(), "local");
  } else if (source === "github") {
    const parsed = typeof repoUrl === "string" && repoUrl.trim().length > 0 ? parseGitHubUrl(repoUrl) : null;
    if (parsed === null) {
      throw new Error("CityCode: the URL must be an https GitHub repo URL, e.g. https://github.com/<owner>/<repo>");
    }
    emit("cloning");
    const clonePath = await cloneRepo(parsed);
    signal.throwIfAborted();
    emit("walking");
    builtResult = await tryBuilt(clonePath, "github");
  } else {
    throw new Error('CityCode: unsupported source — expected "local" or "github"');
  }
  signal.throwIfAborted();
  emit("layout");
  return finalizeBuilt(builtResult);
}

function graphMilestoneToStage(
  emit: (stage: AnalysisStage, detail?: string, progress?: ParserUnitProgress) => void,
  stage: "parsing" | "skimming",
): NonNullable<BuildGraphOptions["onProgress"]> {
  return (event) => {
    if (event.stage === "walked") {
      emit(stage, `${event.files} files`);
      return;
    }
    if (
      event.stage === "file" &&
      (event.processed === 1 || event.processed % 25 === 0 || event.processed === event.total)
    ) {
      emit(stage, undefined, { processed: event.processed, total: event.total });
    }
  };
}

function finalizeBuilt(result: BuildGraphResult): BuiltAnalysis {
  return {
    graph: result.graph,
    layout: computeCityLayout(result.graph),
    warnings: result.warnings,
    skim: result.skim,
  };
}

interface SnapshotRequest {
  source?: unknown;
  path?: unknown;
  repoUrl?: unknown;
  compare: boolean;
  notify: Notify;
  signal: AbortSignal;
  diffAndClassify: (analysis: AnalysisRecord) => Promise<DiffResult>;
}

async function trySnapshot(request: SnapshotRequest): Promise<PipelineResult | null> {
  const { source, path: inputPath, repoUrl, compare, diffAndClassify, notify, signal } = request;
  const emit = (stage: AnalysisStage, detail?: string): void => notify?.(stage, detail);
  if (source === "local") {
    if (typeof inputPath !== "string" || inputPath.trim().length === 0) return null;
    const root = path.resolve(inputPath.trim());
    const fingerprint = localWalkFingerprint(root);
    if (fingerprint === null) return null;
    const repoInfo = await getRepoInfo(root);
    signal.throwIfAborted();
    const repoKey = computeRepoKey({ source: "local", repoPath: forwardSlash(root) });
    const snapshot = loadSnapshot(repoKey, repoInfo.headSha);
    if (snapshot === undefined || snapshot.stateFingerprint !== fingerprint.hash) return null;
    const analysis = analysisRecordFromSnapshot(snapshot);
    if (analysis === undefined) return null;
    emit("loading-snapshot");
    return respondFromSnapshot(analysis, repoKey, compare, diffAndClassify, signal);
  }
  if (source === "github") {
    const parsed = typeof repoUrl === "string" && repoUrl.trim().length > 0 ? parseGitHubUrl(repoUrl) : null;
    if (parsed === null) return null;
    const cloneDir = clonePathFor(parsed);
    const localSha = await readCloneHeadSha(cloneDir);
    if (localSha === undefined) return null;
    const repoKey = computeRepoKey({ source: "github", repoPath: forwardSlash(cloneDir) });
    const snapshot = loadSnapshot(repoKey, localSha);
    if (snapshot === undefined) return null;
    const remoteSha = await resolveRemoteHead(parsed.httpsUrl);
    signal.throwIfAborted();
    if (remoteSha !== undefined && remoteSha !== localSha) return null;
    const analysis = analysisRecordFromSnapshot(snapshot);
    if (analysis === undefined) return null;
    emit("loading-snapshot");
    return respondFromSnapshot(analysis, repoKey, compare, diffAndClassify, signal);
  }
  return null;
}

async function respondFromSnapshot(
  analysis: AnalysisRecord,
  _repoKey: string,
  compare: boolean,
  diffAndClassify: SnapshotRequest["diffAndClassify"],
  signal: AbortSignal,
): Promise<PipelineResult> {
  storeAnalysis(analysis);
  if (!compare) return { status: 200, body: toAnalyzeResponse(analysis, { fromCache: true }) };

  const { changeSet, diff, workdirDiff: wd } = await diffAndClassify(analysis);
  if (wd !== undefined) storeWorkdirDiff(analysis.analysisId, wd);
  if (diff !== undefined) storeCommitDiff(analysis.analysisId, diff);
  signal.throwIfAborted();
  return { status: 200, body: toAnalyzeResponse(analysis, { changeSet, fromCache: true }) };
}

function saveAnalysisSnapshot(analysis: AnalysisRecord): void {
  const repoKey = computeRepoKey(analysis.graph);
  const stale = loadSnapshot(repoKey, analysis.graph.headSha);
  saveSnapshot(snapshotFromAnalysis(analysis, stale), repoKey, analysis.graph.headSha);
}

function pipelineError(error: unknown, signal: AbortSignal): PipelineResult {
  if (signal.aborted || (error instanceof Error && error.name === "AbortError")) {
    return { status: 400, body: { error: "CityCode: analysis cancelled", cancelled: true } };
  }
  const message = error instanceof Error ? error.message : "CityCode: analysis failed";
  return { status: 400, body: { error: message } };
}

function forwardSlash(value: string): string {
  return value.split(path.sep).join("/");
}
