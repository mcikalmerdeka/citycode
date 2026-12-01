import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Drawer } from "../components/workspace/Drawer";
import {
  compareAnalysisQueryKey,
  compareCachePolicy,
  compareSummaryQueryKey,
  CompareDetails,
  fetchSummary,
} from "../components/ui/CompareBar";
import { FileWorkspace } from "../components/workspace/FileWorkspace";
import { analysisRevisionKeys, WorkbenchShell } from "../components/workspace/WorkbenchShell";
import { compareStatusColor } from "../components/ui/FileTree";
import { StatsBar } from "../components/ui/StatsBar";
import type { AnalysisSession } from "../components/ui/useAnalysisSession";
import { COMPARE_ACCENTS } from "../lib/city/theme";
import type { NodeStatus } from "../lib/diff/apply";
import { makeAnalysisResponse, makeCompareAnalysisResponse } from "./helpers/analysis";

afterEach(() => vi.unstubAllGlobals());

const noop = () => {};
const asyncNoop = async () => false;

function makeSession(result: AnalysisSession["result"]): AnalysisSession {
  return {
    result,
    status: result === null ? "idle" : "ready",
    history: [],
    error: null,
    request: result === null ? null : { source: "local", path: result.graph.repoPath },
    startedAt: null,
    analyze: asyncNoop,
    cancel: noop,
    reanalyze: asyncNoop,
    applyCompareResult: () => false,
  };
}

function renderWorkbench(session: AnalysisSession): string {
  const client = new QueryClient();
  return renderToStaticMarkup(createElement(
    QueryClientProvider,
    { client },
    createElement(WorkbenchShell, {
      session,
      city: createElement("div", null, "CITY_CANVAS"),
      onOpenGuide: noop,
    }),
  ));
}

describe("WorkbenchShell", () => {
  it("namespaces sibling revision keys and changes both when the analysis revision changes", () => {
    const first = analysisRevisionKeys("a".repeat(64));
    const second = analysisRevisionKeys("b".repeat(64));
    expect(first).toEqual({
      workbenchKey: `workbench:${"a".repeat(64)}`,
      guidanceKey: `guidance:${"a".repeat(64)}`,
    });
    expect(first.workbenchKey).not.toBe(first.guidanceKey);
    expect(second.workbenchKey).not.toBe(first.workbenchKey);
    expect(second.guidanceKey).not.toBe(first.guidanceKey);
  });

  it("renders one focused import location and explains the city metaphor when empty", () => {
    const html = renderWorkbench(makeSession(null));

    expect(html.match(/<form/g)).toHaveLength(1);
    expect(html).toContain("See your codebase as a little town");
    expect(html).toContain("Every file becomes a building");
    expect(html).toContain("Local folder");
    expect(html).not.toContain("CITY_CANVAS");
    expect(html).not.toContain(">Reanalyze<");
  });

  it("renders stable explorer, city, and file workspace regions with visible provenance", () => {
    const response = {
      ...makeAnalysisResponse(),
      fromCache: true as const,
      skim: true as const,
      warnings: [
        { path: "src/a.ts", message: "First warning" },
        { path: "src/b.ts", message: "Second warning" },
      ],
    };
    const html = renderWorkbench(makeSession(response));

    expect(html).toContain('aria-label="Repository explorer"');
    expect(html).toContain('aria-label="City viewport"');
    expect(html).toContain('aria-label="File workspace"');
    expect(html).toContain("CITY_CANVAS");
    expect(html).toContain("2 warnings");
    expect(html).toContain("First warning");
    expect(html).toContain("cached");
    expect(html).toContain("skim");
    expect(html.match(/>Reanalyze</g)).toHaveLength(1);
    expect(html).not.toContain(">Import<");
    expect(html).toContain('role="separator"');
  });

  it("shows real file metadata when the Details tab is selected", () => {
    const response = makeAnalysisResponse();
    const html = renderToStaticMarkup(createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(FileWorkspace, {
        result: response,
        selectedId: "src/a.ts",
        initialTab: "details",
      }),
    ));

    expect(html).toContain("Details");
    expect(html).toContain("src/a.ts");
    expect(html).toContain("functions");
    expect(html).toContain("alpha");
    expect(html).toContain("L1–3");
    expect(html).toContain(">Code<");
  });

  it("uses the shared workspace for guided source instead of a separate floating viewer", () => {
    const response = makeAnalysisResponse();
    const html = renderToStaticMarkup(createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(FileWorkspace, {
        result: response,
        selectedId: null,
        guidedStep: {
          fileId: "src/a.ts",
          title: "Read alpha",
          narration: "AI-generated explanation of the checked range",
          startLine: 1,
          endLine: 1,
          excerpt: { startLine: 1, lines: ["const alpha = 1;"] },
        },
      }),
    ));

    expect(html).toContain('aria-label="Source: src/a.ts"');
    expect(html).toContain("Open full file");
    expect(html).toContain("Preview from the grounded trace");
    expect(html).toContain("AI-generated explanation");
  });
});

describe("workbench accessibility and shared visual contracts", () => {
  it("renders a labelled modal drawer only while open", () => {
    const openHtml = renderToStaticMarkup(createElement(Drawer, {
      open: true,
      title: "Repository files",
      onClose: noop,
    }, createElement("p", null, "Drawer contents")));
    const closedHtml = renderToStaticMarkup(createElement(Drawer, {
      open: false,
      title: "Repository files",
      onClose: noop,
    }, createElement("p", null, "Drawer contents")));

    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('aria-modal="true"');
    expect(openHtml).toContain("Repository files");
    expect(openHtml).toContain("Drawer contents");
    expect(closedHtml).toBe("");
  });

  it("uses the shared compare palette for every tree status", () => {
    for (const status of Object.keys(COMPARE_ACCENTS) as NodeStatus[]) {
      expect(compareStatusColor(status)).toBe(COMPARE_ACCENTS[status]);
    }
  });

  it("keeps the four stats and adds optional source provenance", () => {
    const response = makeAnalysisResponse();
    const html = renderToStaticMarkup(createElement(StatsBar, {
      layout: response.layout,
      fromCache: true,
      skim: true,
      source: "Local folder",
      headSha: response.graph.headSha,
    }));

    for (const label of ["files", "districts", "streets", "imports", "cached", "skim", "Local folder", "ccccccc"]) {
      expect(html).toContain(label);
    }
    expect(html.match(/class="stat-item"/g)).toHaveLength(4);
  });
});

describe("compare revision and refresh contracts", () => {
  const identity = { repoKey: "local:E:/fixture", analysisId: "a".repeat(64), mode: "workdir" as const };

  it("separates analysis and change identities in query keys", () => {
    expect(compareAnalysisQueryKey(identity)).not.toEqual(
      compareAnalysisQueryKey({ ...identity, analysisId: "b".repeat(64) }),
    );
    expect(compareSummaryQueryKey(identity, "c".repeat(64))).not.toEqual(
      compareSummaryQueryKey(identity, "d".repeat(64)),
    );
    expect(compareSummaryQueryKey(identity, "c".repeat(64))).toContain("c".repeat(64));
  });

  it("keeps immutable previous-compare data but refetches workdir on entry", () => {
    expect(compareCachePolicy("prev")).toEqual({ staleTime: Number.POSITIVE_INFINITY, refetchOnMount: false });
    expect(compareCachePolicy("workdir")).toEqual({ staleTime: 0, refetchOnMount: "always" });
  });

  it("posts the analysis and change identities for summaries", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ summary: "Checked", cached: false }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSummary({ ...identity, changeId: "c".repeat(64) }, "workdir")).resolves.toEqual({
      summary: "Checked",
      cached: false,
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      repoKey: identity.repoKey,
      analysisId: identity.analysisId,
      changeId: "c".repeat(64),
      mode: "workdir",
    });
  });

  it("keeps direct change counts and source context usable when summary generation fails", () => {
    const data = makeCompareAnalysisResponse();
    if (data.changeSet === undefined) throw new Error("expected compare fixture");
    data.changeSet.counts = { modified: 2, added: 1, deleted: 3, renamed: 0, untracked: 4 };
    const html = renderToStaticMarkup(createElement(CompareDetails, {
      mode: "workdir",
      changeQuery: { isPending: false, isError: false, error: null, data },
      summaryQuery: { isPending: false, isError: true, error: new Error("LLM offline") },
    }));

    for (const text of ["2 modified", "1 added", "3 deleted", "4 untracked", "LLM offline"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("HEAD vs. working directory");
  });
});
