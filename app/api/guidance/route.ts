import { NextResponse } from "next/server";

import { isRevisionId } from "@/lib/analysis/contracts";
import type { RepoGuide } from "@/lib/guidance/types";
import { getCachedGuide, getStoredAnalysis, rememberGuide } from "@/lib/llm/graphCache";
import { LlmConfigError, getLlmClient } from "@/lib/llm/client";
import { generateRepoGuide } from "@/lib/llm/guidePrompts";
import { selectKeyFiles } from "@/lib/llm/keyFiles";
import {
  DEFAULT_LLM_MODEL,
  LLM_MODELS,
  ensureGuideModel,
  guideModelId,
  normalizeLlmModelId,
} from "@/lib/llm/models";
import { loadSnapshot, loadSnapshotGuide } from "@/lib/snapshot/load";
import { updateSnapshot } from "@/lib/snapshot/save";

export const runtime = "nodejs";

interface GuidanceBody {
  repoKey?: unknown;
  analysisId?: unknown;
  model?: unknown;
  probe?: unknown;
}

function findExistingGuide(
  repoKey: string,
  headSha: string | undefined,
  analysisId: string,
): RepoGuide | undefined {
  for (const model of LLM_MODELS) {
    const warm = getCachedGuide(analysisId, model.id);
    if (warm !== undefined) return ensureGuideModel(warm);
  }
  const snapshot = loadSnapshot(repoKey, headSha);
  if (snapshot?.analysisId !== analysisId) return undefined;
  for (const model of LLM_MODELS) {
    const guide = snapshot.repoGuides?.[model.id];
    if (guide !== undefined) return ensureGuideModel(guide);
  }
  const legacy = snapshot.repoGuide;
  return legacy !== undefined && guideModelId(legacy) === DEFAULT_LLM_MODEL
    ? ensureGuideModel(legacy)
    : undefined;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: GuidanceBody;
  try {
    body = (await request.json()) as GuidanceBody;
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
  const cached = getCachedGuide(analysisId, modelId);
  if (cached !== undefined) {
    return NextResponse.json({ guide: ensureGuideModel(cached), cached: true });
  }
  const persisted = loadSnapshotGuide(repoKey, graph.headSha, modelId, analysisId);
  if (persisted !== undefined) {
    rememberGuide(analysisId, persisted);
    return NextResponse.json({ guide: persisted, cached: true });
  }
  if (body.probe === true) {
    const existing = findExistingGuide(repoKey, graph.headSha, analysisId);
    return NextResponse.json(existing === undefined ? { cached: false } : { guide: existing, cached: true });
  }

  try {
    getLlmClient(modelId);
    const keyFiles = await selectKeyFiles(graph, analysis.fileStats);
    const { guide } = await generateRepoGuide(graph, keyFiles, modelId, { skim: analysis.skim });
    if (getStoredAnalysis(repoKey, analysisId) === undefined) {
      return NextResponse.json({ error: "CityCode: analysis changed while generating guidance" }, { status: 409 });
    }
    rememberGuide(analysisId, guide);
    updateSnapshot(repoKey, graph.headSha, (snapshot) => {
      snapshot.repoGuides = { ...(snapshot.repoGuides ?? {}), [modelId]: guide };
      snapshot.repoGuide = guide;
      delete snapshot.workflowDetails;
    }, undefined, analysisId);
    return NextResponse.json({ guide, cached: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "CityCode: repo guidance failed";
    return NextResponse.json({ error: message }, { status: error instanceof LlmConfigError ? 503 : 502 });
  }
}
