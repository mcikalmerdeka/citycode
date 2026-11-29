import { NextResponse } from "next/server";

import { isSourceRangeRequest } from "@/lib/analysis/contracts";
import { getStoredAnalysis } from "@/lib/llm/graphCache";
import { readSourceRange, SourceReadError } from "@/lib/source/reader";

export const runtime = "nodejs";

/** Return only a graph-approved, revision-fresh, bounded source range. */
export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  if (!isSourceRangeRequest(body)) {
    return NextResponse.json({ error: "CityCode: invalid source range request" }, { status: 400 });
  }
  const analysis = getStoredAnalysis(body.repoKey, body.analysisId);
  if (analysis === undefined) {
    return NextResponse.json({ error: "CityCode: unknown or stale analysis revision" }, { status: 400 });
  }
  const startLine = body.startLine ?? 1;
  const endLine = body.endLine ?? startLine + 399;
  try {
    const result = await readSourceRange(analysis, body.fileId, startLine, endLine);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SourceReadError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "CityCode: source read failed" }, { status: 500 });
  }
}
