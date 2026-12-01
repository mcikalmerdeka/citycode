import { NextResponse } from "next/server";

import {
  NDJSON_CONTENT_TYPE,
  encodeNdjsonLine,
  isNdjsonContentType,
} from "@/lib/progress";

import { runAnalyzePipeline } from "./pipeline";

export const runtime = "nodejs";

/** HTTP validation and JSON/NDJSON negotiation; execution lives in pipeline.ts. */
export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "CityCode: request body must be valid JSON" }, { status: 400 });
  }
  if (payload === null || typeof payload !== "object") {
    return NextResponse.json({ error: "CityCode: request body must be a JSON object" }, { status: 400 });
  }

  const record = payload as Record<string, unknown>;
  const { mode } = record;
  if (mode !== undefined && mode !== "static" && mode !== "prev" && mode !== "workdir") {
    return NextResponse.json(
      { error: 'CityCode: unsupported mode — expected "static", "prev" or "workdir"' },
      { status: 400 },
    );
  }

  if (!isNdjsonAccept(request.headers.get("accept"))) {
    const { status, body } = await runAnalyzePipeline(record, undefined, request.signal);
    return NextResponse.json(body, { status });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const push = (line: string): void => controller.enqueue(encoder.encode(line));
      try {
        const { status, body } = await runAnalyzePipeline(
          record,
          (stage, detail, progress) => {
            push(encodeNdjsonLine({
              type: "progress",
              stage,
              ...(detail !== undefined && detail.length > 0 ? { detail } : {}),
              ...(progress !== undefined ? { processed: progress.processed, total: progress.total } : {}),
            }));
          },
          request.signal,
        );
        if (status === 200) {
          push(encodeNdjsonLine({ type: "result", result: body as Record<string, unknown> }));
        } else {
          const failure = body as { error?: unknown; cancelled?: unknown };
          push(encodeNdjsonLine({
            type: "error",
            error: typeof failure.error === "string" ? failure.error : "CityCode: analysis failed",
            ...(failure.cancelled === true ? { cancelled: true as const } : {}),
          }));
        }
      } catch (error) {
        const cancelled = request.signal.aborted || (error instanceof Error && error.name === "AbortError");
        const message = cancelled
          ? "CityCode: analysis cancelled"
          : error instanceof Error ? error.message : "CityCode: analysis failed";
        push(encodeNdjsonLine({ type: "error", error: message, ...(cancelled ? { cancelled: true as const } : {}) }));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": NDJSON_CONTENT_TYPE, "Cache-Control": "no-store" },
  });
}

function isNdjsonAccept(accept: string | null): boolean {
  if (accept === null) return false;
  return accept.split(",").some((part) => isNdjsonContentType(part));
}
