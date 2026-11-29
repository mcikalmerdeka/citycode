import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { POST } from "../app/api/analyze/route";
import { runAnalyzePipeline } from "../app/api/analyze/pipeline";
import {
  NDJSON_ACCEPT,
  encodeNdjsonLine,
  isNdjsonContentType,
  parseNdjsonLine,
  readNdjsonLines,
} from "../lib/progress";
import { cleanup, makeTempDir, writeFiles } from "./helpers/fixtures";
import { resetStoresForTests } from "../lib/llm/graphCache";

/**
 * Phase 7 — pipeline stage feedback. Unit tests for the NDJSON contract
 * (lib/progress.ts) plus route-level integration of the streamed analyze
 * path: coarse progress milestones in order, then the terminal result or
 * error line. The no-Accept-header path keeps the plain-JSON shape that
 * CompareBar and tests/snapshot.test.ts rely on — those tests prove it.
 */

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) {
    cleanup(dir);
  }
  dirs.length = 0;
  resetStoresForTests();
});

describe("ndjson line codec", () => {
  it("round-trips progress, error and result lines", () => {
    expect(parseNdjsonLine(encodeNdjsonLine({ type: "progress", stage: "parsing", detail: "3 files" })))
      .toEqual({ type: "progress", stage: "parsing", detail: "3 files" });
    expect(parseNdjsonLine(encodeNdjsonLine({ type: "error", error: "CityCode: boom" })))
      .toEqual({ type: "error", error: "CityCode: boom" });
    expect(parseNdjsonLine(encodeNdjsonLine({ type: "error", error: "CityCode: analysis cancelled", cancelled: true })))
      .toEqual({ type: "error", error: "CityCode: analysis cancelled", cancelled: true });
    expect(parseNdjsonLine(encodeNdjsonLine({ type: "result", result: { repoKey: "k" } })))
      .toEqual({ type: "result", result: { repoKey: "k" } });
  });

  it("is blank-safe and rejects malformed lines", () => {
    expect(parseNdjsonLine("")).toBeNull();
    expect(parseNdjsonLine("  \n")).toBeNull();
    expect(parseNdjsonLine("{not json")).toBeNull();
    expect(parseNdjsonLine("plain text")).toBeNull();
    expect(parseNdjsonLine('{"type":"unknown"}')).toBeNull();
    expect(parseNdjsonLine('{"type":"progress","stage":"invented"}')).toBeNull();
  });

  it("content-type negotiation helper", () => {
    expect(isNdjsonContentType("application/x-ndjson")).toBe(true);
    expect(isNdjsonContentType("application/x-ndjson; charset=utf-8")).toBe(true);
    expect(isNdjsonContentType("application/json")).toBe(false);
    expect(isNdjsonContentType(null)).toBe(false);
    expect(isNdjsonContentType(undefined)).toBe(false);
  });

  it("readNdjsonLines yields complete lines across chunk boundaries", async () => {
    const encoder = new TextEncoder();
    const chunks = [encoder.encode('{"a":1}\n{"b'), encoder.encode('":2}\n')];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const lines: string[] = [];
    for await (const line of readNdjsonLines(body)) {
      lines.push(line);
    }
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });
});

/* ------------------------------------------------------------------ *
 * /api/analyze — streamed route-level integration
 * ------------------------------------------------------------------ */

const FIXTURE_FILES = [
  { path: "src/a.ts", contents: 'import { b } from "./b";\nexport function alpha() { return b(); }\n' },
  { path: "src/b.ts", contents: "export function beta() { return 1; }\n" },
];

/** POST to the route with the NDJSON Accept header (streaming contract). */
async function analyzeStreamed(dir: string) {
  const request = new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: `${NDJSON_ACCEPT}; q=0.9, application/json`,
    },
    body: JSON.stringify({ source: "local", path: dir }),
  });
  return POST(request);
}

/** POST without the Accept header stays single-JSON (the compat path). */
async function analyzeJson(dir: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const request = new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "local", path: dir }),
  });
  const response = await POST(request);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("POST /api/analyze — NDJSON stage stream", () => {
  it("streams ordered milestones then the result line for a fixture repo", async () => {
    const dir = makeTempDir("citycode-prog-");
    dirs.push(dir);
    writeFiles(dir, FIXTURE_FILES);

    const response = await analyzeStreamed(dir);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")?.split(";")[0]).toBe(NDJSON_ACCEPT);
    if (response.body === null) throw new Error("expected a body");

    const stages: string[] = [];
    const fileCounts: string[] = [];
    let result: Record<string, unknown> | undefined;
    for await (const line of readNdjsonLines(response.body)) {
      const event = parseNdjsonLine(line);
      if (event === null) continue;
      if (event.type === "progress") {
        stages.push(event.stage);
        if (event.processed !== undefined && event.total !== undefined) {
          fileCounts.push(`${event.processed}/${event.total}`);
        }
      } else if (event.type === "result") {
        result = event.result;
      } else {
        throw new Error(`unexpected error line: ${event.error}`);
      }
    }

    expect(stages).toEqual([
      "checking-cache",
      "walking",
      "parsing",
      "parsing",
      "parsing",
      "layout",
      "saving",
    ]);
    expect(fileCounts).toEqual(["1/2", "2/2"]);
    expect(result).toBeDefined();
    expect(result?.repoKey).toBeTypeOf("string");
    const graph = result?.graph as { files: unknown[] };
    expect(graph.files).toHaveLength(2);
    expect(result?.skim).toBeUndefined(); // full parse — no skim marker
  }, 60_000);

  it("streams a readable error terminal line for a nonexistent folder", async () => {
    const request = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: `${NDJSON_ACCEPT}; q=0.9, application/json`,
      },
      body: JSON.stringify({ source: "local", path: path.join(os.tmpdir(), "citycode-definitely-missing") }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
    if (response.body === null) throw new Error("expected a body");

    const events: string[] = [];
    let errorLine: string | undefined;
    for await (const line of readNdjsonLines(response.body)) {
      const event = parseNdjsonLine(line);
      if (event === null) continue;
      if (event.type === "error") {
        errorLine = event.error;
      } else {
        events.push(JSON.stringify(event));
      }
    }

    // The "walking" milestone fires before the folder is even inspected —
    // a coarse stage signal, not a claim of success.
    expect(events).toEqual([
      '{"type":"progress","stage":"checking-cache"}',
      '{"type":"progress","stage":"walking"}',
    ]);
    expect(errorLine).toMatch(/input folder does not exist/);
  }, 60_000);

  it("recovers LOC overflow through the same explicit skim pipeline signal", async () => {
    const dir = makeTempDir("citycode-progloc-");
    dirs.push(dir);
    writeFiles(dir, [{ path: "big.ts", contents: Array.from({ length: 20 }, () => "const n = 1;").join("\n") }]);
    const stages: string[] = [];

    const { status, body } = await runAnalyzePipeline(
      { source: "local", path: dir },
      (stage) => stages.push(stage),
      new AbortController().signal,
      { buildOptions: { maxTotalLoc: 10 } },
    );

    expect(status).toBe(200);
    expect(stages[0]).toBe("checking-cache");
    expect(stages).toContain("skimming");
    expect(body).toMatchObject({ skim: true });
  }, 60_000);

  it("throttles file counts to the first, twenty-fifth, and final file", async () => {
    const dir = makeTempDir("citycode-progthrottle-");
    dirs.push(dir);
    writeFiles(dir, Array.from({ length: 27 }, (_, index) => ({
      path: `f${index}.ts`,
      contents: `export const value${index} = ${index};\n`,
    })));
    const processed: number[] = [];

    const { status } = await runAnalyzePipeline(
      { source: "local", path: dir },
      (_stage, _detail, progress) => {
        if (progress !== undefined) processed.push(progress.processed);
      },
      new AbortController().signal,
    );

    expect(status).toBe(200);
    expect(processed).toEqual([1, 25, 27]);
  }, 60_000);

  it("an aborted stream ends with cancellation and never emits a result", async () => {
    const controller = new AbortController();
    controller.abort();
    const request = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: NDJSON_ACCEPT },
      body: JSON.stringify({ source: "local", path: "unused" }),
      signal: controller.signal,
    });

    const response = await POST(request);
    if (response.body === null) throw new Error("expected a body");
    const events = [];
    for await (const line of readNdjsonLines(response.body)) {
      const event = parseNdjsonLine(line);
      if (event !== null) events.push(event);
    }

    expect(events.some((event) => event.type === "result")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "error", error: "CityCode: analysis cancelled", cancelled: true });
  });

  it("without the Accept header the JSON path stays byte-compatible", async () => {
    const dir = makeTempDir("citycode-progjson-");
    dirs.push(dir);
    writeFiles(dir, FIXTURE_FILES);

    const first = await analyzeJson(dir);
    expect(first.status).toBe(200);
    expect(first.body.fromCache).toBeUndefined();

    const second = await analyzeJson(dir);
    expect(second.status).toBe(200);
    expect(second.body.fromCache).toBe(true);
    expect(JSON.stringify(second.body.graph)).toBe(JSON.stringify(first.body.graph));
  }, 60_000);
});
