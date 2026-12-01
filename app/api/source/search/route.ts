import { NextResponse } from "next/server";

import { isSourceSearchRequest } from "@/lib/analysis/contracts";
import { getStoredAnalysis } from "@/lib/llm/graphCache";
import { searchGraphSource, SourceReadError } from "@/lib/source/reader";

export const runtime = "nodejs";

/** Literal, case-insensitive search within one graph-approved source file. */
export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  if (!isSourceSearchRequest(body)) {
    return NextResponse.json({ error: "CityCode: invalid source search request" }, { status: 400 });
  }
  const analysis = getStoredAnalysis(body.repoKey, body.analysisId);
  if (analysis === undefined) {
    return NextResponse.json({ error: "CityCode: unknown or stale analysis revision" }, { status: 400 });
  }
  try {
    const result = await searchGraphSource(analysis, body.fileId, body.query);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SourceReadError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "CityCode: source search failed" }, { status: 500 });
  }
}
