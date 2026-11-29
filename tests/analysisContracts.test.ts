import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchAnalyzeJson,
  fetchAnalyzeStream,
  isAnalyzeResponse,
  isRevisionId,
  type AnalyzeResponse,
} from "../lib/analysis/contracts";
import { makeAnalysisResponse, makeCompareAnalysisResponse } from "./helpers/analysis";

function mutable(response: AnalyzeResponse): Record<string, unknown> {
  return structuredClone(response) as unknown as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("analysis response contract", () => {
  it("accepts static, compare, cached, and skim responses", () => {
    expect(isAnalyzeResponse(makeAnalysisResponse())).toBe(true);
    expect(isAnalyzeResponse(makeCompareAnalysisResponse())).toBe(true);
    expect(isAnalyzeResponse({ ...makeAnalysisResponse(), fromCache: true })).toBe(true);
    expect(isAnalyzeResponse({ ...makeAnalysisResponse(), skim: true })).toBe(true);
  });

  it("rejects stale responses without a valid analysis revision", () => {
    const stale = mutable(makeAnalysisResponse());
    Reflect.deleteProperty(stale, "analysisId");
    expect(isAnalyzeResponse(stale)).toBe(false);

    for (const analysisId of ["", "abc", "A".repeat(64), 42, null]) {
      expect(isAnalyzeResponse({ ...makeAnalysisResponse(), analysisId })).toBe(false);
    }
  });

  it("requires a change identity whenever compare data is present", () => {
    const compare = makeCompareAnalysisResponse();
    if (compare.changeSet === undefined) throw new Error("expected compare fixture");
    Reflect.deleteProperty(compare.changeSet, "changeId");
    expect(isAnalyzeResponse(compare)).toBe(false);
    expect(
      isAnalyzeResponse({
        ...makeCompareAnalysisResponse(),
        changeSet: { ...makeCompareAnalysisResponse().changeSet!, changeId: "not-a-revision" },
      }),
    ).toBe(false);
  });

  it("rejects negative and non-finite geometry", () => {
    const negative = makeAnalysisResponse();
    negative.layout.buildings[0].w = -1;
    expect(isAnalyzeResponse(negative)).toBe(false);

    const nan = makeAnalysisResponse();
    nan.layout.buildings[0].h = Number.NaN;
    expect(isAnalyzeResponse(nan)).toBe(false);

    const infinitePoint = makeAnalysisResponse();
    infinitePoint.layout.districts[0].x = Number.POSITIVE_INFINITY;
    expect(isAnalyzeResponse(infinitePoint)).toBe(false);
  });

  it("rejects malformed warnings and unsupported source languages", () => {
    const warning = makeAnalysisResponse();
    Reflect.set(warning.warnings, "0", { path: "src/a.ts", message: 42 });
    expect(isAnalyzeResponse(warning)).toBe(false);

    const language = makeAnalysisResponse();
    Reflect.set(language.graph.files[0], "language", "javascript");
    expect(isAnalyzeResponse(language)).toBe(false);
  });
});

describe("revision identity guard", () => {
  it("accepts only 64 lowercase hexadecimal characters", () => {
    expect(isRevisionId("0123456789abcdef".repeat(4))).toBe(true);
    expect(isRevisionId("g".repeat(64))).toBe(false);
    expect(isRevisionId("a".repeat(63))).toBe(false);
  });
});

describe("fetchAnalyzeJson", () => {
  it("returns only structurally valid analysis responses", async () => {
    const response = makeAnalysisResponse();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(response)));
    await expect(fetchAnalyzeJson({ source: "local", path: "E:/fixture" })).resolves.toEqual(response);
  });

  it("rejects malformed success bodies instead of casting them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ repoKey: "local:old" })));
    await expect(fetchAnalyzeJson({ source: "local", path: "E:/fixture" })).rejects.toThrow(
      "expected shape",
    );
  });
});

describe("fetchAnalyzeStream", () => {
  it("emits checked progress and returns the checked terminal result", async () => {
    const response = makeAnalysisResponse();
    const stream = [
      JSON.stringify({ type: "progress", stage: "walking", detail: "2 files" }),
      JSON.stringify({ type: "result", result: response }),
      "",
    ].join("\n");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
    })));
    const events: unknown[] = [];

    await expect(fetchAnalyzeStream(
      { source: "local", path: "E:/fixture" },
      undefined,
      (event) => events.push(event),
    )).resolves.toEqual(response);
    expect(events).toEqual([{ type: "progress", stage: "walking", detail: "2 files" }]);
  });

  it("distinguishes a server cancellation from a terminal failure", async () => {
    const stream = `${JSON.stringify({
      type: "error",
      error: "CityCode: analysis cancelled",
      cancelled: true,
    })}\n`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    })));

    await expect(fetchAnalyzeStream({ source: "local", path: "E:/fixture" })).rejects.toMatchObject({
      name: "AbortError",
      message: "CityCode: analysis cancelled",
    });
  });
});
