import { NextResponse } from "next/server";

import { isRevisionId } from "@/lib/analysis/contracts";
import { readSourceLines } from "@/lib/guidance/sources";
import {
  getCachedGuide,
  getCachedWorkflow,
  getStoredAnalysis,
  rememberWorkflow,
} from "@/lib/llm/graphCache";
import { LlmConfigError, getLlmClient } from "@/lib/llm/client";
import { traceWorkflow } from "@/lib/llm/guidePrompts";
import { LLM_MODELS, normalizeLlmModelId } from "@/lib/llm/models";
import { loadSnapshot, loadSnapshotGuide } from "@/lib/snapshot/load";
import { updateSnapshot } from "@/lib/snapshot/save";

export const runtime = "nodejs";

interface WorkflowBody {
  repoKey?: unknown;
  analysisId?: unknown;
  workflowId?: unknown;
  model?: unknown;
}

function workflowSnapshotKey(modelId: string, workflowId: string): string {
  return `${modelId}:${workflowId}`;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: WorkflowBody;
  try {
    body = (await request.json()) as WorkflowBody;
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  const { repoKey, analysisId, workflowId } = body;
  if (typeof repoKey !== "string" || repoKey.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: repoKey" }, { status: 400 });
  }
  if (!isRevisionId(analysisId)) {
    return NextResponse.json({ error: "CityCode: missing or invalid field: analysisId" }, { status: 400 });
  }
  if (typeof workflowId !== "string" || workflowId.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: workflowId" }, { status: 400 });
  }
  const modelId = normalizeLlmModelId(body.model);
  if (modelId === null) {
    return NextResponse.json(
      { error: `CityCode: unknown model — pick one of: ${LLM_MODELS.map((model) => model.id).join(", ")}` },
      { status: 400 },
    );
  }

  const analysis = getStoredAnalysis(repoKey, analysisId);
  if (analysis === undefined) {
    return NextResponse.json({ error: "CityCode: unknown or stale analysis revision" }, { status: 400 });
  }
  const { graph } = analysis;
  const cached = getCachedWorkflow(analysisId, modelId, workflowId);
  if (cached !== undefined) return NextResponse.json({ detail: cached, cached: true });

  const snapshot = loadSnapshot(repoKey, graph.headSha);
  const persisted = snapshot?.analysisId === analysisId
    ? snapshot.workflowDetails?.[workflowSnapshotKey(modelId, workflowId)]
    : undefined;
  if (persisted !== undefined) {
    rememberWorkflow(analysisId, modelId, persisted);
    return NextResponse.json({ detail: persisted, cached: true });
  }

  const guide = getCachedGuide(analysisId, modelId) ??
    loadSnapshotGuide(repoKey, graph.headSha, modelId, analysisId);
  const workflow = guide?.workflows.find((candidate) => candidate.id === workflowId);
  if (workflow === undefined) {
    return NextResponse.json({ error: "CityCode: unknown workflow for this analysis and model" }, { status: 400 });
  }

  try {
    getLlmClient(modelId);
    const sources = await readSourceLines(
      graph,
      workflow.route.map((stop) => stop.fileId),
      analysis.fileStats,
    );
    const { detail } = await traceWorkflow(graph, workflow, sources, modelId);
    if (getStoredAnalysis(repoKey, analysisId) === undefined) {
      return NextResponse.json({ error: "CityCode: analysis changed while tracing workflow" }, { status: 409 });
    }
    rememberWorkflow(analysisId, modelId, detail);
    updateSnapshot(repoKey, graph.headSha, (stored) => {
      stored.workflowDetails = {
        ...(stored.workflowDetails ?? {}),
        [workflowSnapshotKey(modelId, detail.workflowId)]: detail,
      };
    }, undefined, analysisId);
    return NextResponse.json({ detail, cached: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CityCode: workflow trace failed";
    return NextResponse.json({ error: message }, { status: error instanceof LlmConfigError ? 503 : 502 });
  }
}
