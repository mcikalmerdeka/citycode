import { NextResponse } from "next/server";

import { isRevisionId } from "@/lib/analysis/contracts";
import { getCachedGuide, getStoredAnalysis, rememberGuide } from "@/lib/llm/graphCache";
import { LlmConfigError, getLlmClient } from "@/lib/llm/client";
import { designWorkflow } from "@/lib/llm/guidePrompts";
import { LLM_MODELS, guideModelId, normalizeLlmModelId } from "@/lib/llm/models";
import { loadSnapshotGuide } from "@/lib/snapshot/load";
import { updateSnapshot } from "@/lib/snapshot/save";

export const runtime = "nodejs";

const MAX_QUESTION_CHARS = 300;
const MAX_WORKFLOWS = 30;

interface AskBody {
  repoKey?: unknown;
  analysisId?: unknown;
  question?: unknown;
  model?: unknown;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: AskBody;
  try {
    body = (await request.json()) as AskBody;
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  const { repoKey, analysisId } = body;
  if (typeof repoKey !== "string" || repoKey.length === 0) {
    return NextResponse.json({ error: "CityCode: missing field: repoKey" }, { status: 400 });
  }
  if (!isRevisionId(analysisId)) {
    return NextResponse.json({ error: "CityCode: missing or invalid field: analysisId" }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.replace(/\s+/g, " ").trim() : "";
  if (question.length === 0) {
    return NextResponse.json({ error: "CityCode: type a question first" }, { status: 400 });
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return NextResponse.json(
      { error: `CityCode: keep the question under ${MAX_QUESTION_CHARS} characters` },
      { status: 400 },
    );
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
  const guide = getCachedGuide(analysisId, modelId) ??
    loadSnapshotGuide(repoKey, graph.headSha, modelId, analysisId);
  if (guide === undefined) {
    return NextResponse.json({ error: "CityCode: the guide is not available for this analysis and model" }, { status: 400 });
  }
  const same = guide.workflows.find((workflow) => workflow.question?.toLowerCase() === question.toLowerCase());
  if (same !== undefined) return NextResponse.json({ workflow: same, existing: true });
  if (guide.workflows.length >= MAX_WORKFLOWS) {
    return NextResponse.json({ error: `CityCode: the guide already has ${MAX_WORKFLOWS} demos — that is the limit` }, { status: 400 });
  }

  try {
    getLlmClient(modelId);
    const { workflow } = await designWorkflow(
      graph,
      question,
      guide.workflows.map((item) => item.id),
      modelId,
      { skim: analysis.skim },
    );
    if (getStoredAnalysis(repoKey, analysisId) === undefined) {
      return NextResponse.json({ error: "CityCode: analysis changed while creating the demo" }, { status: 409 });
    }
    const current = getCachedGuide(analysisId, modelId) ?? guide;
    const updated = { ...current, workflows: [...current.workflows, workflow] };
    rememberGuide(analysisId, updated);
    updateSnapshot(repoKey, graph.headSha, (snapshot) => {
      snapshot.repoGuides = { ...(snapshot.repoGuides ?? {}), [guideModelId(updated)]: updated };
      snapshot.repoGuide = updated;
    }, undefined, analysisId);
    return NextResponse.json({ workflow, existing: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CityCode: could not create that demo";
    return NextResponse.json({ error: message }, { status: error instanceof LlmConfigError ? 503 : 502 });
  }
}
