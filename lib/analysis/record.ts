import type { AnalyzeChangeSet, AnalyzeResponse } from "./contracts";
import { computeAnalysisId } from "./identity";
import type { CityLayout } from "../city/layout";
import type { BuildWarning } from "../parser/buildGraph";
import { computeRepoKey } from "../repoKey";
import { localWalkFingerprint } from "../snapshot/fingerprint";
import { carryOverSummaries } from "../snapshot/save";
import { SNAPSHOT_VERSION, type Snapshot, type SnapshotFileStats } from "../snapshot/schema";
import type { CodeGraph } from "../types";

export interface AnalysisRecord {
  analysisId: string;
  stateFingerprint: string;
  fileStats: SnapshotFileStats;
  skim: boolean;
  graph: CodeGraph;
  layout: CityLayout;
  warnings: BuildWarning[];
}

export interface AnalysisRecordInput {
  graph: CodeGraph;
  layout: CityLayout;
  warnings: BuildWarning[];
  skim: boolean;
}

/** Capture freshness and derive the revision exactly once at the analysis boundary. */
export function createAnalysisRecord(input: AnalysisRecordInput): AnalysisRecord {
  let stateFingerprint: string;
  let fileStats: SnapshotFileStats = {};
  if (input.graph.source === "local") {
    const fingerprint = localWalkFingerprint(input.graph.repoPath);
    if (fingerprint === null) throw new Error("CityCode: could not fingerprint the analyzed source");
    stateFingerprint = fingerprint.hash;
    fileStats = fingerprint.entries;
  } else {
    stateFingerprint = input.graph.headSha ?? "none";
  }
  const analysisId = computeAnalysisId({
    repoKey: computeRepoKey(input.graph),
    headSha: input.graph.headSha,
    stateFingerprint,
    skim: input.skim,
  });
  return { ...input, analysisId, stateFingerprint, fileStats };
}

/** Accept persisted data only when its location, HEAD, and derived revision agree. */
export function analysisRecordFromSnapshot(snapshot: Snapshot): AnalysisRecord | undefined {
  const { graph } = snapshot;
  if (
    snapshot.source !== graph.source ||
    snapshot.repoPathOrUrl !== graph.repoPath ||
    snapshot.headSha !== graph.headSha
  ) {
    return undefined;
  }
  const skim = snapshot.skim === true;
  const analysisId = computeAnalysisId({
    repoKey: computeRepoKey(graph),
    headSha: graph.headSha,
    stateFingerprint: snapshot.stateFingerprint,
    skim,
  });
  if (snapshot.analysisId !== analysisId) return undefined;
  return {
    analysisId,
    stateFingerprint: snapshot.stateFingerprint,
    fileStats: snapshot.fileStats,
    skim,
    graph,
    layout: snapshot.layout,
    warnings: snapshot.warnings,
  };
}

export function toAnalyzeResponse(
  record: AnalysisRecord,
  options: { changeSet?: AnalyzeChangeSet; fromCache?: true } = {},
): AnalyzeResponse {
  return {
    analysisId: record.analysisId,
    graph: record.graph,
    layout: record.layout,
    warnings: record.warnings,
    repoKey: computeRepoKey(record.graph),
    ...(options.changeSet !== undefined ? { changeSet: options.changeSet } : {}),
    ...(options.fromCache === true ? { fromCache: true } : {}),
    ...(record.skim ? { skim: true as const } : {}),
  };
}

/** Persist a new revision; explanations survive only for byte-stat-identical files. */
export function snapshotFromAnalysis(record: AnalysisRecord, stale?: Snapshot): Snapshot {
  const snapshot: Snapshot = {
    version: SNAPSHOT_VERSION,
    analysisId: record.analysisId,
    source: record.graph.source,
    repoPathOrUrl: record.graph.repoPath,
    headSha: record.graph.headSha,
    stateFingerprint: record.stateFingerprint,
    fileStats: record.fileStats,
    graph: record.graph,
    layout: record.layout,
    warnings: record.warnings,
    llmSummaries: carryOverSummaries(stale?.llmSummaries ?? {}, record.fileStats),
    compareSummaries: stale?.compareSummaries ?? {},
    createdAt: new Date().toISOString(),
  };
  if (record.skim) snapshot.skim = true;
  return snapshot;
}
