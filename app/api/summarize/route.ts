import { NextResponse } from "next/server";

import { isRevisionId } from "@/lib/analysis/contracts";
import { computeCommitChangeId, computeWorkdirChangeId } from "@/lib/analysis/identity";
import type { AnalysisRecord } from "@/lib/analysis/record";
import type { ChangedFile } from "@/lib/git/diff";
import {
  getCompareSummary,
  getStoredAnalysis,
  getStoredCommitDiff,
  getStoredWorkdirDiff,
  rememberCompareSummary,
} from "@/lib/llm/graphCache";
import { LlmConfigError, getLlmClient } from "@/lib/llm/client";
import { summarizeDiff } from "@/lib/llm/prompts";
import { compareSummarySlot } from "@/lib/snapshot/key";
import { loadSnapshot } from "@/lib/snapshot/load";
import { updateSnapshot } from "@/lib/snapshot/save";

export const runtime = "nodejs";

type CompareMode = "prev" | "workdir";

interface SummarizeBody {
  repoKey?: unknown;
  analysisId?: unknown;
  changeId?: unknown;
  mode?: unknown;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: SummarizeBody;
  try {
    body = (await request.json()) as SummarizeBody;
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  const { repoKey, analysisId } = body;
  const mode = body.mode ?? "prev";
  if (typeof repoKey !== "string" || repoKey.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: repoKey" }, { status: 400 });
  }
  if (!isRevisionId(analysisId)) {
    return NextResponse.json({ error: "CityCode: missing or invalid field: analysisId" }, { status: 400 });
  }
  if (mode !== "prev" && mode !== "workdir") {
    return NextResponse.json({ error: 'CityCode: unsupported mode — expected "prev" or "workdir"' }, { status: 400 });
  }
  if (body.changeId !== undefined && !isRevisionId(body.changeId)) {
    return NextResponse.json({ error: "CityCode: invalid field: changeId" }, { status: 400 });
  }

  const analysis = getStoredAnalysis(repoKey, analysisId);
  if (analysis === undefined) {
    return NextResponse.json({ error: "CityCode: unknown or stale analysis revision" }, { status: 400 });
  }
  const resolved = resolveDiff(analysis, mode);
  if (resolved === undefined) {
    return NextResponse.json({ error: "CityCode: no compare diff captured for this analysis" }, { status: 400 });
  }
  if (body.changeId !== undefined && body.changeId !== resolved.changeId) {
    return NextResponse.json({ error: "CityCode: compare state changed — refresh before summarizing" }, { status: 409 });
  }
  return summarize(repoKey, analysis, mode, resolved.changeId, resolved.files);
}

function resolveDiff(
  analysis: AnalysisRecord,
  mode: CompareMode,
): { changeId: string; files: ChangedFile[] } | undefined {
  if (mode === "workdir") {
    const diff = getStoredWorkdirDiff(analysis.analysisId);
    return diff === undefined ? undefined : {
      changeId: computeWorkdirChangeId(analysis.analysisId, diff.workdirHash),
      files: diff.files,
    };
  }
  const diff = getStoredCommitDiff(analysis.analysisId);
  return diff === undefined ? undefined : {
    changeId: computeCommitChangeId(analysis.analysisId, diff),
    files: diff.files,
  };
}

async function summarize(
  repoKey: string,
  analysis: AnalysisRecord,
  mode: CompareMode,
  changeId: string,
  files: ChangedFile[],
): Promise<NextResponse> {
  const { analysisId } = analysis;
  const cached = getCompareSummary(analysisId, changeId);
  if (cached !== undefined) return NextResponse.json({ summary: cached, cached: true });

  const slot = compareSummarySlot(mode, changeId);
  const snapshot = loadSnapshot(repoKey, analysis.graph.headSha);
  const persisted = snapshot?.analysisId === analysisId ? snapshot.compareSummaries[slot] : undefined;
  if (persisted !== undefined) {
    rememberCompareSummary(analysisId, changeId, persisted);
    return NextResponse.json({ summary: persisted, cached: true });
  }

  if (files.length === 0) {
    const summary = mode === "workdir"
      ? "The working directory is clean — nothing is about to be committed."
      : "No files changed between these two commits.";
    rememberCompareSummary(analysisId, changeId, summary);
    updateSnapshot(repoKey, analysis.graph.headSha, (stored) => {
      stored.compareSummaries[slot] = summary;
    }, undefined, analysisId);
    return NextResponse.json({ summary, cached: false });
  }

  try {
    getLlmClient();
    const { summary } = await summarizeDiff(files);
    const current = resolveDiff(analysis, mode);
    if (getStoredAnalysis(repoKey, analysisId) === undefined || current?.changeId !== changeId) {
      return NextResponse.json({ error: "CityCode: compare state changed while summarizing" }, { status: 409 });
    }
    rememberCompareSummary(analysisId, changeId, summary);
    updateSnapshot(repoKey, analysis.graph.headSha, (stored) => {
      stored.compareSummaries[slot] = summary;
    }, undefined, analysisId);
    return NextResponse.json({ summary, cached: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CityCode: change summary failed";
    return NextResponse.json({ error: message }, { status: error instanceof LlmConfigError ? 503 : 502 });
  }
}
