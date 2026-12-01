import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  SourceErrorNotice,
  SourceLines,
  SourceViewer,
} from "../components/ui/SourceViewer";
import {
  adjacentSourceRange,
  centeredSourceRange,
  initialSourceRange,
  mergedSourceLines,
  sourceDisplayRows,
  sourceRangeQueryKey,
  sourceSearchQueryKey,
  SourceHttpError,
} from "../components/ui/useSourceFile";
import type { SourceRangeResponse } from "../lib/analysis/contracts";
import { makeAnalysisResponse } from "./helpers/analysis";

const identity = {
  repoKey: "local:E:/fixture",
  analysisId: "a".repeat(64),
  fileId: "src/a.ts",
};

function range(startLine: number, endLine: number, totalLines = 900): SourceRangeResponse {
  return {
    analysisId: identity.analysisId,
    fileId: identity.fileId,
    language: "typescript",
    startLine,
    endLine,
    totalLines,
    lines: Array.from({ length: Math.max(0, endLine - startLine + 1) }, (_, index) => `line ${startLine + index}`),
    hasPrevious: startLine > 1,
    hasNext: endLine < totalLines,
  };
}

function renderWithClient<P extends object>(component: ComponentType<P>, props: P, client = new QueryClient()) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(component, props)));
}

describe("source range helpers", () => {
  it("starts with 400 lines and centers jumps with clamped file edges", () => {
    expect(initialSourceRange()).toEqual({ startLine: 1, endLine: 400 });
    expect(centeredSourceRange(5, 1000)).toEqual({ startLine: 1, endLine: 400 });
    expect(centeredSourceRange(900, 1000)).toEqual({ startLine: 601, endLine: 1000 });
    expect(centeredSourceRange(500, 1000)).toEqual({ startLine: 301, endLine: 700 });
    expect(centeredSourceRange(1, 0)).toEqual({ startLine: 0, endLine: 0 });
  });

  it("derives one adjacent chunk at a time without crossing adjacency flags", () => {
    const middle = range(401, 800);
    expect(adjacentSourceRange(middle, "previous")).toEqual({ startLine: 1, endLine: 400 });
    expect(adjacentSourceRange(middle, "next")).toEqual({ startLine: 801, endLine: 900 });
    expect(adjacentSourceRange(range(1, 400), "previous")).toBeNull();
    expect(adjacentSourceRange(range(801, 900), "next")).toBeNull();
  });

  it("merges overlapping chunks by real line number and retains explicit gaps", () => {
    const merged = mergedSourceLines([range(3, 4, 5), range(1, 3, 5)]);
    expect(merged.map((line) => line.line)).toEqual([1, 2, 3, 4]);

    const rows = sourceDisplayRows([range(1, 2, 5), range(5, 5, 5)], 5);
    expect(rows).toEqual([
      { kind: "line", line: 1, text: "line 1" },
      { kind: "line", line: 2, text: "line 2" },
      { kind: "gap", startLine: 3, endLine: 4 },
      { kind: "line", line: 5, text: "line 5" },
    ]);
  });

  it("includes repository and revision identity in both query keys", () => {
    expect(sourceRangeQueryKey(identity, { startLine: 1, endLine: 400 })).toEqual([
      "source-range", identity.analysisId, identity.fileId, 1, 400, identity.repoKey,
    ]);
    expect(sourceSearchQueryKey(identity, "alpha")).toEqual([
      "source-search", identity.analysisId, identity.fileId, "alpha", identity.repoKey,
    ]);
  });
});

describe("source line presentation", () => {
  it("renders real line numbers, active highlighting, and an explicit unloaded range", () => {
    const html = renderToStaticMarkup(createElement(SourceLines, {
      rows: sourceDisplayRows([range(1, 2, 5), range(5, 5, 5)], 5),
      language: "ts",
      activeStart: 2,
      activeEnd: 2,
      onLoadRange: () => {},
    }));

    expect(html).toContain('data-line="2"');
    expect(html).toContain('data-first-active=""');
    expect(html).toContain("Load lines 3–4");
    expect(html.replace(/<[^>]+>/g, "")).toContain("line 5");
  });

  it("provides dedicated stale and oversized-source recovery states", () => {
    const stale = renderToStaticMarkup(createElement(SourceErrorNotice, {
      error: new SourceHttpError("Source changed", 409),
      onReanalyze: () => {},
    }));
    const oversized = renderToStaticMarkup(createElement(SourceErrorNotice, {
      error: new SourceHttpError("Source exceeds 600,000 bytes", 413),
      onReanalyze: () => {},
    }));

    expect(stale).toContain("Source changed after this analysis");
    expect(stale).toContain("Reanalyze");
    expect(oversized).toContain("Source exceeds 600,000 bytes");
    expect(oversized).toContain("600,000");
  });
});

describe("SourceViewer", () => {
  it("renders loaded full-file source with navigation, search, and exact-copy actions", () => {
    const client = new QueryClient();
    const response = makeAnalysisResponse();
    const data = { ...range(1, 2, 2), lines: ["const alpha = 1;", "return alpha;"] };
    client.setQueryData(sourceRangeQueryKey(identity, { startLine: 1, endLine: 400 }), data);
    const html = renderWithClient(SourceViewer, {
      mode: "full",
      ...identity,
      functions: response.graph.files[0].functions,
      onReanalyze: () => {},
    }, client);

    expect(html).toContain("src/a.ts");
    expect(html.replace(/<[^>]+>/g, "")).toContain("const alpha = 1;");
    expect(html).toContain("Jump to symbol");
    expect(html).toContain("Go to line");
    expect(html).toContain("Search file");
    expect(html).toContain("Copy loaded lines");
    expect(html).not.toContain("Load lines");
  });

  it("renders an honest zero-line file instead of a phantom first line", () => {
    const client = new QueryClient();
    client.setQueryData(sourceRangeQueryKey(identity, { startLine: 1, endLine: 400 }), {
      ...range(0, 0, 0),
      lines: [],
      hasPrevious: false,
      hasNext: false,
    });
    const html = renderWithClient(SourceViewer, {
      mode: "full",
      ...identity,
      functions: [],
      onReanalyze: () => {},
    }, client);

    expect(html).toContain("This file is empty");
    expect(html).not.toContain('data-line="1"');
  });

  it("shows loading while no source chunk is available", () => {
    const html = renderWithClient(SourceViewer, {
      mode: "full",
      ...identity,
      functions: [],
      onReanalyze: () => {},
    });

    expect(html).toContain("Loading exact source");
    expect(html).toContain('aria-busy="true"');
  });

  it("renders a guided preview immediately but disables copy until exact source arrives", () => {
    const html = renderWithClient(SourceViewer, {
      mode: "guided",
      ...identity,
      excerpt: { startLine: 8, lines: ["const before = true;", "const active = true;", "const after = true;"] },
      startLine: 9,
      endLine: 9,
      onReanalyze: () => {},
      onOpenFullFile: () => {},
    });

    expect(html.replace(/<[^>]+>/g, "")).toContain("const active = true;");
    expect(html).toContain("Preview from the grounded trace");
    expect(html).toContain("Loading exact source");
    expect(html).toContain("Open full file");
    expect(html).toContain("Copy disabled until exact source loads");
  });
});
