import { afterEach, describe, expect, it } from "vitest";

import { POST as askPost } from "../app/api/guidance/ask/route";
import { POST as guidePost } from "../app/api/guidance/route";
import { POST as workflowPost } from "../app/api/guidance/workflow/route";
import { POST as explainPost } from "../app/api/explain/route";
import { POST as summarizePost } from "../app/api/summarize/route";
import { computeAnalysisId, computeCommitChangeId, computeWorkdirChangeId } from "../lib/analysis/identity";
import { analysisRecordFromSnapshot, snapshotFromAnalysis, toAnalyzeResponse } from "../lib/analysis/record";
import {
  getCachedGuide,
  getCachedSummary,
  getCachedWorkflow,
  getCompareSummary,
  getStoredAnalysis,
  getStoredGraph,
  rememberCompareSummary,
  rememberGuide,
  rememberSummary,
  rememberWorkflow,
  resetStoresForTests,
  storeAnalysis,
} from "../lib/llm/graphCache";
import { computeRepoKey } from "../lib/repoKey";
import type { RepoGuide, WorkflowDetail } from "../lib/guidance/types";
import { makeAnalysisRecord } from "./helpers/analysis";

const FILE_ID = "src/a.ts";
const MODEL_ID = "gpt-6-luna";
const GUIDE: RepoGuide = {
  identity: "guide",
  model: MODEL_ID,
  workflows: [],
  features: [],
  readingPath: [],
  dataFlow: "",
};
const DETAIL: WorkflowDetail = {
  workflowId: "flow",
  steps: [{ fileId: FILE_ID, title: "Step", narration: "Narration", startLine: 1, endLine: 1 }],
};

function identityInput(overrides: Record<string, unknown> = {}) {
  return {
    repoKey: "local:E:/fixture",
    headSha: "c".repeat(40),
    stateFingerprint: "f".repeat(64),
    skim: false,
    ...overrides,
  };
}

afterEach(() => resetStoresForTests());

describe("analysis and change identity", () => {
  it("derives stable 64-hex analysis IDs from every revision input", () => {
    const first = computeAnalysisId(identityInput());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(computeAnalysisId(identityInput())).toBe(first);
    for (const changed of [
      { repoKey: "local:E:/other" },
      { headSha: "d".repeat(40) },
      { headSha: undefined },
      { stateFingerprint: "e".repeat(64) },
      { skim: true },
    ]) {
      expect(computeAnalysisId(identityInput(changed))).not.toBe(first);
    }
  });

  it("separates commit and workdir change identities by analysis and compared state", () => {
    const analysisId = computeAnalysisId(identityInput());
    const diff = { files: [], headSha: "c".repeat(40), baseSha: "d".repeat(40) };
    expect(computeCommitChangeId(analysisId, diff)).toMatch(/^[0-9a-f]{64}$/);
    expect(computeCommitChangeId(analysisId, diff)).not.toBe(
      computeCommitChangeId("b".repeat(64), diff),
    );
    expect(computeWorkdirChangeId(analysisId, "workdir-a")).not.toBe(
      computeWorkdirChangeId(analysisId, "workdir-b"),
    );
  });
});

describe("current revision store and derived caches", () => {
  it("requires repo and analysis ID to match the current revision", () => {
    const record = makeAnalysisRecord();
    const repoKey = computeRepoKey(record.graph);
    storeAnalysis(record);
    expect(getStoredAnalysis(repoKey, record.analysisId)).toBe(record);
    expect(getStoredGraph(repoKey, record.analysisId)).toBe(record.graph);
    expect(getStoredAnalysis(repoKey, "b".repeat(64))).toBeUndefined();
    expect(getStoredAnalysis("local:E:/other", record.analysisId)).toBeUndefined();
  });

  it("replacement invalidates the old revision and every derived warm entry", () => {
    const first = makeAnalysisRecord();
    const second = makeAnalysisRecord({ analysisId: "b".repeat(64) });
    const repoKey = computeRepoKey(first.graph);
    const changeId = "c".repeat(64);
    storeAnalysis(first);
    rememberSummary(first.analysisId, FILE_ID, "summary");
    rememberGuide(first.analysisId, GUIDE);
    rememberWorkflow(first.analysisId, MODEL_ID, DETAIL);
    rememberCompareSummary(first.analysisId, changeId, "changes");

    storeAnalysis(second);

    expect(getStoredAnalysis(repoKey, first.analysisId)).toBeUndefined();
    expect(getStoredAnalysis(repoKey, second.analysisId)).toBe(second);
    expect(getCachedSummary(first.analysisId, FILE_ID)).toBeUndefined();
    expect(getCachedGuide(first.analysisId, MODEL_ID)).toBeUndefined();
    expect(getCachedWorkflow(first.analysisId, MODEL_ID, DETAIL.workflowId)).toBeUndefined();
    expect(getCompareSummary(first.analysisId, changeId)).toBeUndefined();
  });
});

describe("snapshot revision conversion", () => {
  it("carries an untouched explanation into a new revision and drops an edited one", () => {
    const first = makeAnalysisRecord();
    const second = makeAnalysisRecord({ analysisId: "b".repeat(64) });
    const stale = snapshotFromAnalysis(first);
    stale.llmSummaries[FILE_ID] = { text: "still accurate", size: 42, mtimeMs: 100 };

    const untouched = snapshotFromAnalysis(second, stale);
    expect(untouched.analysisId).toBe(second.analysisId);
    expect(untouched.llmSummaries[FILE_ID]?.text).toBe("still accurate");

    const edited = snapshotFromAnalysis(
      makeAnalysisRecord({ fileStats: { [FILE_ID]: { size: 42, mtimeMs: 101 } } }),
      stale,
    );
    expect(edited.llmSummaries[FILE_ID]).toBeUndefined();
  });

  it("revalidates a snapshot's derived ID and emits the shared response contract", () => {
    const record = makeAnalysisRecord();
    const snapshot = snapshotFromAnalysis(record);
    expect(analysisRecordFromSnapshot(snapshot)?.analysisId).toBe(record.analysisId);
    expect(analysisRecordFromSnapshot({ ...snapshot, analysisId: "b".repeat(64) })).toBeUndefined();
    expect(toAnalyzeResponse(record, { fromCache: true })).toMatchObject({
      analysisId: record.analysisId,
      repoKey: computeRepoKey(record.graph),
      fromCache: true,
    });
  });
});

describe("revision-required LLM routes", () => {
  const record = makeAnalysisRecord();
  const repoKey = computeRepoKey(record.graph);
  const cases = [
    ["explain", explainPost, { fileId: FILE_ID }],
    ["guide", guidePost, {}],
    ["workflow", workflowPost, { workflowId: "flow" }],
    ["ask", askPost, { question: "How does it work?" }],
    ["summarize", summarizePost, { mode: "prev" }],
  ] as const;

  for (const [name, post, fields] of cases) {
    it(`${name} rejects missing and wrong analysis IDs`, async () => {
      storeAnalysis(record);
      const call = (body: unknown) => post(new Request("http://localhost/api/revision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }));
      expect((await call({ repoKey, ...fields })).status).toBe(400);
      expect((await call({ repoKey, analysisId: "b".repeat(64), ...fields })).status).toBe(400);
    });
  }
});
