import type { AnalyzeResponse } from "../../lib/analysis/contracts";
import { computeAnalysisId } from "../../lib/analysis/identity";
import type { AnalysisRecord } from "../../lib/analysis/record";
import { computeRepoKey } from "../../lib/repoKey";

/** A complete valid response used at HTTP-guard and presentational boundaries. */
export function makeAnalysisResponse(): AnalyzeResponse {
  return {
    analysisId: "a".repeat(64),
    repoKey: "local:E:/fixture",
    graph: {
      files: [
        {
          id: "src/a.ts",
          path: "src/a.ts",
          loc: 3,
          language: "typescript",
          functions: [{ name: "alpha", startLine: 1, endLine: 3 }],
          externalImports: [],
          unresolvedImports: [],
        },
      ],
      edges: [],
      headSha: "c".repeat(40),
      repoPath: "E:/fixture",
      source: "local",
    },
    layout: {
      buildings: [{ fileId: "src/a.ts", x: -2, z: 3, w: 4, d: 5, h: 6 }],
      districts: [{ path: "src", label: "src", x: -2, z: 3, w: 8, d: 9, depth: 0 }],
      roads: [],
      repoPath: "E:/fixture",
    },
    warnings: [],
  };
}

export function makeAnalysisRecord(overrides: Partial<AnalysisRecord> = {}): AnalysisRecord {
  const response = makeAnalysisResponse();
  const stateFingerprint = overrides.stateFingerprint ?? "f".repeat(64);
  const skim = overrides.skim ?? false;
  const analysisId = overrides.analysisId ?? computeAnalysisId({
    repoKey: computeRepoKey(response.graph),
    headSha: response.graph.headSha,
    stateFingerprint,
    skim,
  });
  return {
    analysisId,
    stateFingerprint,
    fileStats: { "src/a.ts": { size: 42, mtimeMs: 100 } },
    skim,
    graph: response.graph,
    layout: response.layout,
    warnings: response.warnings,
    ...overrides,
  };
}

export function makeCompareAnalysisResponse(): AnalyzeResponse {
  return {
    ...makeAnalysisResponse(),
    changeSet: {
      changeId: "b".repeat(64),
      headSha: "c".repeat(40),
      baseSha: "d".repeat(40),
      changes: [],
      counts: { modified: 0, added: 0, deleted: 0, renamed: 0, untracked: 0 },
    },
  };
}
