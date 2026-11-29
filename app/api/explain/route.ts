import { NextResponse } from "next/server";

import { isRevisionId } from "@/lib/analysis/contracts";
import { getCachedSummary, getStoredAnalysis, rememberSummary } from "@/lib/llm/graphCache";
import { LlmConfigError, getLlmClient } from "@/lib/llm/client";
import { explainFile } from "@/lib/llm/prompts";
import { loadSnapshot } from "@/lib/snapshot/load";
import { updateSnapshot } from "@/lib/snapshot/save";

export const runtime = "nodejs";

interface ExplainBody {
  repoKey?: unknown;
  analysisId?: unknown;
  fileId?: unknown;
}

/** Explain one file only within the caller's current analysis revision. */
export async function POST(request: Request): Promise<NextResponse> {
  let body: ExplainBody;
  try {
    body = (await request.json()) as ExplainBody;
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  const { repoKey, analysisId, fileId } = body;
  if (typeof repoKey !== "string" || repoKey.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: repoKey" }, { status: 400 });
  }
  if (!isRevisionId(analysisId)) {
    return NextResponse.json({ error: "CityCode: missing or invalid field: analysisId" }, { status: 400 });
  }
  if (typeof fileId !== "string" || fileId.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: fileId" }, { status: 400 });
  }

  const analysis = getStoredAnalysis(repoKey, analysisId);
  if (analysis === undefined) {
    return NextResponse.json({ error: "CityCode: unknown or stale analysis revision" }, { status: 400 });
  }
  const { graph } = analysis;
  const file = graph.files.find((candidate) => candidate.id === fileId);
  if (file === undefined) {
    return NextResponse.json({ error: "CityCode: unknown fileId for this analysis" }, { status: 400 });
  }

  const cached = getCachedSummary(analysisId, fileId);
  if (cached !== undefined) return NextResponse.json({ summary: cached, cached: true });

  const snapshot = loadSnapshot(repoKey, graph.headSha);
  const persisted = snapshot?.analysisId === analysisId ? snapshot.llmSummaries[fileId] : undefined;
  const stats = analysis.fileStats[fileId];
  const persistedIsFresh = persisted !== undefined && (
    graph.source === "github" ||
    (stats !== undefined && persisted.size === stats.size && persisted.mtimeMs === stats.mtimeMs)
  );
  if (persisted !== undefined && persistedIsFresh) {
    rememberSummary(analysisId, fileId, persisted.text);
    return NextResponse.json({ summary: persisted.text, cached: true });
  }

  try {
    getLlmClient();
    const { summary } = await explainFile(graph, file);
    if (getStoredAnalysis(repoKey, analysisId) === undefined) {
      return NextResponse.json({ error: "CityCode: analysis changed while explaining — reanalyze" }, { status: 409 });
    }
    rememberSummary(analysisId, fileId, summary);
    updateSnapshot(repoKey, graph.headSha, (stored) => {
      stored.llmSummaries[fileId] = {
        text: summary,
        size: stats?.size ?? 0,
        mtimeMs: stats?.mtimeMs ?? 0,
      };
    }, undefined, analysisId);
    return NextResponse.json({ summary, cached: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CityCode: explanation failed";
    return NextResponse.json({ error: message }, { status: error instanceof LlmConfigError ? 503 : 502 });
  }
}
