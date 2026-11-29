/** Server-only current-revision store and revision-scoped derived caches. */
import type { AnalysisRecord } from "../analysis/record";
import type { CommitDiff } from "../git/diff";
import type { WorkdirDiff } from "../git/workdir";
import type { RepoGuide, WorkflowDetail } from "../guidance/types";
import { computeRepoKey } from "../repoKey";
import { guideModelId } from "./models";

const analysisStore = new Map<string, AnalysisRecord>();
const currentAnalysisByRepo = new Map<string, string>();
const commitDiffStore = new Map<string, CommitDiff>();
const workdirDiffStore = new Map<string, WorkdirDiff>();
const compareSummaryCache = new Map<string, string>();
const guideCache = new Map<string, RepoGuide>();
const workflowCache = new Map<string, WorkflowDetail>();
const summaryCache = new Map<string, string>();

function scopedKey(...parts: string[]): string {
  return parts.join("\u0000");
}

function dropKeysWithPrefix(cache: Map<string, unknown>, analysisId: string): void {
  const prefix = `${analysisId}\u0000`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

/** Remove a superseded revision and all artifacts whose inputs it owned. */
function dropRevision(analysisId: string): void {
  analysisStore.delete(analysisId);
  commitDiffStore.delete(analysisId);
  workdirDiffStore.delete(analysisId);
  for (const cache of [compareSummaryCache, guideCache, workflowCache, summaryCache]) {
    dropKeysWithPrefix(cache, analysisId);
  }
}

/** Store by analysis ID and atomically make it the repo's only current revision. */
export function storeAnalysis(record: AnalysisRecord): void {
  const repoKey = computeRepoKey(record.graph);
  const previous = currentAnalysisByRepo.get(repoKey);
  if (previous !== undefined && previous !== record.analysisId) dropRevision(previous);
  analysisStore.set(record.analysisId, record);
  currentAnalysisByRepo.set(repoKey, record.analysisId);
}

export function getStoredAnalysis(repoKey: string, analysisId: string): AnalysisRecord | undefined {
  if (currentAnalysisByRepo.get(repoKey) !== analysisId) return undefined;
  return analysisStore.get(analysisId);
}

export function getStoredGraph(repoKey: string, analysisId: string): AnalysisRecord["graph"] | undefined {
  return getStoredAnalysis(repoKey, analysisId)?.graph;
}

export function storeCommitDiff(analysisId: string, diff: CommitDiff): void {
  commitDiffStore.set(analysisId, diff);
}

export function getStoredCommitDiff(analysisId: string): CommitDiff | undefined {
  return commitDiffStore.get(analysisId);
}

export function storeWorkdirDiff(analysisId: string, diff: WorkdirDiff): void {
  workdirDiffStore.set(analysisId, diff);
}

export function getStoredWorkdirDiff(analysisId: string): WorkdirDiff | undefined {
  return workdirDiffStore.get(analysisId);
}

export function rememberCompareSummary(analysisId: string, changeId: string, summary: string): void {
  compareSummaryCache.set(scopedKey(analysisId, changeId), summary);
}

export function getCompareSummary(analysisId: string, changeId: string): string | undefined {
  return compareSummaryCache.get(scopedKey(analysisId, changeId));
}

export function rememberGuide(analysisId: string, guide: RepoGuide): void {
  guideCache.set(scopedKey(analysisId, guideModelId(guide)), guide);
}

export function getCachedGuide(analysisId: string, modelId: string): RepoGuide | undefined {
  return guideCache.get(scopedKey(analysisId, modelId));
}

export function rememberWorkflow(analysisId: string, modelId: string, detail: WorkflowDetail): void {
  workflowCache.set(scopedKey(analysisId, modelId, detail.workflowId), detail);
}

export function getCachedWorkflow(
  analysisId: string,
  modelId: string,
  workflowId: string,
): WorkflowDetail | undefined {
  return workflowCache.get(scopedKey(analysisId, modelId, workflowId));
}

export function rememberSummary(analysisId: string, fileId: string, summary: string): void {
  summaryCache.set(scopedKey(analysisId, fileId), summary);
}

export function isExplained(analysisId: string, fileId: string): boolean {
  return summaryCache.has(scopedKey(analysisId, fileId));
}

export function getCachedSummary(analysisId: string, fileId: string): string | undefined {
  return summaryCache.get(scopedKey(analysisId, fileId));
}

export function resetStoresForTests(): void {
  analysisStore.clear();
  currentAnalysisByRepo.clear();
  commitDiffStore.clear();
  workdirDiffStore.clear();
  compareSummaryCache.clear();
  guideCache.clear();
  workflowCache.clear();
  summaryCache.clear();
}
