import { describe, expect, it } from "vitest";

import { pipelineRows, type PipelineStage } from "../components/ui/ProgressStage";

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
