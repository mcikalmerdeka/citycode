import { createHash } from "node:crypto";

import type { CommitDiff } from "../git/diff";

export const ANALYSIS_MODEL_VERSION = 1;

export interface AnalysisIdentityInput {
  repoKey: string;
  headSha?: string;
  stateFingerprint: string;
  skim: boolean;
}

function revisionHash(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

/** Opaque identity of one parsed source state and explicit parser mode. */
export function computeAnalysisId(input: AnalysisIdentityInput): string {
  return revisionHash([
    `citycode-analysis-v${ANALYSIS_MODEL_VERSION}`,
    input.repoKey,
    input.headSha ?? "none",
    input.stateFingerprint,
    input.skim ? "skim" : "full",
  ]);
}

/** Immutable previous-commit comparison identity within one analysis. */
export function computeCommitChangeId(
  analysisId: string,
  diff: Pick<CommitDiff, "baseSha" | "headSha">,
): string {
  return revisionHash([
    "prev",
    analysisId,
    diff.baseSha ?? "none",
    diff.headSha ?? "none",
  ]);
}

/** Content-derived working-directory comparison identity within one analysis. */
export function computeWorkdirChangeId(analysisId: string, workdirHash: string): string {
  return revisionHash(["workdir", analysisId, workdirHash]);
}
