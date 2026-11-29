import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AnalysisTracker } from "../components/workspace/AnalysisTracker";
import { ImportForm } from "../components/ui/ImportForm";
import { pipelineRows, type PipelineStage } from "../components/ui/ProgressStage";
import { makeAnalysisResponse } from "./helpers/analysis";

function stages(rows: ReturnType<typeof pipelineRows>) {
  return rows.map(({ stage, status }) => ({ stage, status }));
}

describe("pipelineRows", () => {
  it("derives cold local progress and a real parsing percentage", () => {
    const history: PipelineStage[] = [
      { stage: "checking-cache" },
      { stage: "walking" },
      { stage: "parsing", processed: 25, total: 100 },
    ];
    const rows = pipelineRows({ source: "local", path: "E:/fixture" }, history, false);

    expect(stages(rows)).toEqual([
      { stage: "checking-cache", status: "complete" },
      { stage: "walking", status: "complete" },
      { stage: "parsing", status: "active" },
      { stage: "layout", status: "upcoming" },
      { stage: "saving", status: "upcoming" },
    ]);
    expect(rows[2]).toMatchObject({ processed: 25, total: 100, percent: 25 });
  });

  it("inserts cloning only for GitHub analyses", () => {
    const rows = pipelineRows(
      { source: "github", repoUrl: "https://github.com/owner/repo" },
      [{ stage: "checking-cache" }],
      false,
    );
    expect(rows.map((row) => row.stage)).toEqual([
      "checking-cache",
      "cloning",
      "walking",
      "parsing",
      "layout",
      "saving",
    ]);
  });

  it("shows only real cache-hit stages after settlement", () => {
    const rows = pipelineRows(
      { source: "local", path: "E:/fixture" },
      [{ stage: "checking-cache" }, { stage: "loading-snapshot" }],
      true,
    );
    expect(stages(rows)).toEqual([
      { stage: "checking-cache", status: "complete" },
      { stage: "loading-snapshot", status: "complete" },
    ]);
  });

  it("retains the skim fallback without inventing upcoming rows", () => {
    const history: PipelineStage[] = [
      { stage: "checking-cache" },
      { stage: "walking" },
      { stage: "parsing", processed: 1, total: 2 },
      { stage: "skimming", processed: 2, total: 2 },
      { stage: "layout" },
      { stage: "saving" },
    ];
    const rows = pipelineRows({ source: "local", path: "E:/fixture" }, history, true);
    expect(rows.map((row) => row.stage)).toEqual([
      "checking-cache",
      "walking",
      "parsing",
      "skimming",
      "layout",
      "saving",
    ]);
    expect(rows.every((row) => row.status === "complete")).toBe(true);
    expect(rows.some((row) => row.status === "upcoming")).toBe(false);
  });
});

describe("AnalysisTracker", () => {
  const noop = () => {};

  it("renders real progress, one concise live region, elapsed metadata, and Cancel", () => {
    const html = renderToStaticMarkup(createElement(AnalysisTracker, {
      request: { source: "local", path: "E:/fixture" },
      history: [
        { stage: "checking-cache" },
        { stage: "walking" },
        { stage: "parsing", processed: 25, total: 100 },
      ],
      status: "analyzing",
      result: null,
      error: null,
      startedAt: 100,
      onCancel: noop,
      onRetry: noop,
    }));

    expect(html).toContain("Parsing code");
    expect(html).toContain("25/100 files");
    expect(html).toContain("25%");
    expect(html).toContain("Cancel");
    expect(html).toContain("Elapsed");
    expect(html.match(/aria-live="polite"/g)).toHaveLength(1);
    expect(html).toContain("Laying out the city");
  });

  it("shows cache and skim provenance without an active cancel control", () => {
    const html = renderToStaticMarkup(createElement(AnalysisTracker, {
      request: { source: "local", path: "E:/fixture" },
      history: [{ stage: "checking-cache" }, { stage: "loading-snapshot" }],
      status: "ready",
      result: { ...makeAnalysisResponse(), fromCache: true, skim: true },
      error: null,
      startedAt: null,
      onCancel: noop,
      onRetry: noop,
    }));

    expect(html).toContain("Loaded from snapshot");
    expect(html).toContain("Summarized analysis");
    expect(html).not.toContain(">Cancel<");
  });

  it("retains the active stage on failure and offers retry", () => {
    const html = renderToStaticMarkup(createElement(AnalysisTracker, {
      request: { source: "local", path: "E:/missing" },
      history: [{ stage: "checking-cache" }, { stage: "walking" }],
      status: "error",
      result: null,
      error: "Folder not found",
      startedAt: null,
      onCancel: noop,
      onRetry: noop,
    }));

    expect(html).toContain("Scanning files");
    expect(html).toContain("Folder not found");
    expect(html).toContain("Retry");
    expect(html).toContain('role="alert"');
  });
});

describe("ImportForm presentation", () => {
  it("disables input while busy and renders the supplied error", () => {
    const html = renderToStaticMarkup(createElement(ImportForm, {
      busy: true,
      error: "Analysis failed",
      onSubmit: () => {},
    }));

    expect(html).toContain("Local folder");
    expect(html).toContain("GitHub URL");
    expect(html).toContain("Building city…");
    expect(html).toContain("Analysis failed");
    expect(html).toContain('role="alert"');
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
