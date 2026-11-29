import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { POST as rangePost } from "../app/api/source/route";
import { POST as searchPost } from "../app/api/source/search/route";
import { computeAnalysisId } from "../lib/analysis/identity";
import type { AnalysisRecord } from "../lib/analysis/record";
import {
  isSourceRangeResponse,
  isSourceSearchResponse,
  type SourceRangeResponse,
} from "../lib/analysis/contracts";
import { resetStoresForTests, storeAnalysis } from "../lib/llm/graphCache";
import { computeRepoKey } from "../lib/repoKey";
import { localWalkFingerprint } from "../lib/snapshot/fingerprint";
import type { CodeGraph, FileLanguage } from "../lib/types";
import { cleanup, makeTempDir, writeFiles, type FixtureFile } from "./helpers/fixtures";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) cleanup(dir);
  dirs.length = 0;
  resetStoresForTests();
});

function languageOf(fileId: string): FileLanguage {
  if (fileId.endsWith(".py")) return "python";
  return fileId.endsWith(".tsx") ? "tsx" : "typescript";
}

function seedAnalysis(files: FixtureFile[]): { root: string; analysis: AnalysisRecord; repoKey: string } {
  const root = makeTempDir("citycode-source-");
  dirs.push(root);
  writeFiles(root, files);
  const repoPath = path.resolve(root).split(path.sep).join("/");
  const graph: CodeGraph = {
    files: files.map((file) => ({
      id: file.path,
      path: file.path,
      loc: file.contents.length === 0 ? 0 : file.contents.split(/\r?\n/).length - (file.contents.endsWith("\n") ? 1 : 0),
      language: languageOf(file.path),
      functions: [],
      externalImports: [],
      unresolvedImports: [],
    })),
    edges: [],
    repoPath,
    source: "local",
  };
  const fingerprint = localWalkFingerprint(root);
  if (fingerprint === null) throw new Error("expected source fingerprint");
  const repoKey = computeRepoKey(graph);
  const analysisId = computeAnalysisId({
    repoKey,
    headSha: graph.headSha,
    stateFingerprint: fingerprint.hash,
    skim: false,
  });
  const analysis: AnalysisRecord = {
    analysisId,
    stateFingerprint: fingerprint.hash,
    fileStats: fingerprint.entries,
    skim: false,
    graph,
    layout: { buildings: [], districts: [], roads: [], repoPath },
    warnings: [],
  };
  storeAnalysis(analysis);
  return { root, analysis, repoKey };
}

async function callRange(body: unknown): Promise<{ status: number; body: unknown; raw: string }> {
  const response = await rangePost(new Request("http://localhost/api/source", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  const raw = await response.text();
  return { status: response.status, body: JSON.parse(raw), raw };
}

async function callSearch(body: unknown): Promise<{ status: number; body: unknown; raw: string }> {
  const response = await searchPost(new Request("http://localhost/api/source/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  const raw = await response.text();
  return { status: response.status, body: JSON.parse(raw), raw };
}

function identity(seed: { analysis: AnalysisRecord; repoKey: string }, fileId: string) {
  return { repoKey: seed.repoKey, analysisId: seed.analysis.analysisId, fileId };
}

describe("POST /api/source exact ranges", () => {
  it("returns the default 400-line chunk and clamps only the final end line", async () => {
    const longLine = `\t${"x".repeat(300)}`;
    const lines = Array.from({ length: 450 }, (_, index) => index === 1 ? longLine : `line ${index + 1};`);
    const seed = seedAnalysis([{ path: "a.ts", contents: `${lines.join("\n")}\n` }]);

    const initial = await callRange(identity(seed, "a.ts"));
    expect(initial.status).toBe(200);
    expect(isSourceRangeResponse(initial.body)).toBe(true);
    const first = initial.body as SourceRangeResponse;
    expect(first).toMatchObject({ startLine: 1, endLine: 400, totalLines: 450, hasPrevious: false, hasNext: true });
    expect(first.lines).toHaveLength(400);
    expect(first.lines[1]).toBe(longLine);

    const explicit = await callRange({ ...identity(seed, "a.ts"), startLine: 1, endLine: 2 });
    expect(explicit.body).toMatchObject({ startLine: 1, endLine: 2, lines: [lines[0], longLine] });

    const final = await callRange({ ...identity(seed, "a.ts"), startLine: 400, endLine: 500 });
    expect(final.body).toMatchObject({
      startLine: 400,
      endLine: 450,
      totalLines: 450,
      hasPrevious: true,
      hasNext: false,
    });
    expect((final.body as SourceRangeResponse).lines).toHaveLength(51);
  });

  it("represents a zero-line file without a phantom line", async () => {
    const seed = seedAnalysis([{ path: "empty.ts", contents: "" }]);
    const result = await callRange(identity(seed, "empty.ts"));
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      startLine: 0,
      endLine: 0,
      totalLines: 0,
      lines: [],
      hasPrevious: false,
      hasNext: false,
    });
  });

  it("preserves BOM, Unicode, long lines, and exact text while removing CRLF terminators", async () => {
    const contents = "\uFEFF😀x Needle\r\nconst value = \"A\";\r\n";
    const seed = seedAnalysis([{ path: "unicode.ts", contents }]);
    const range = await callRange(identity(seed, "unicode.ts"));
    expect(range.body).toMatchObject({ lines: ["\uFEFF😀x Needle", "const value = \"A\";"], totalLines: 2 });

    const search = await callSearch({ ...identity(seed, "unicode.ts"), query: "needle" });
    expect(search.status).toBe(200);
    expect(isSourceSearchResponse(search.body)).toBe(true);
    expect(search.body).toMatchObject({
      matchCount: 1,
      hasMore: false,
      matches: [{ line: 1, column: 6, preview: "\uFEFF😀x Needle" }],
    });
  });
});

describe("POST /api/source/search literal bounded matching", () => {
  it("treats regular-expression characters literally and reports UTF-16 columns", async () => {
    const seed = seedAnalysis([{ path: "literal.ts", contents: "dot.name\nbracket[0]\nplain text\n" }]);
    const dot = await callSearch({ ...identity(seed, "literal.ts"), query: "." });
    expect(dot.body).toMatchObject({ matchCount: 1, matches: [{ line: 1, column: 4 }] });
    const bracket = await callSearch({ ...identity(seed, "literal.ts"), query: "[" });
    expect(bracket.body).toMatchObject({ matchCount: 1, matches: [{ line: 2, column: 8 }] });
  });

  it("counts every matching line but returns only the first 100 detailed matches", async () => {
    const contents = Array.from({ length: 105 }, (_, index) => `needle ${index}`).join("\n");
    const seed = seedAnalysis([{ path: "many.ts", contents }]);
    const result = await callSearch({ ...identity(seed, "many.ts"), query: "NEEDLE" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ matchCount: 105, hasMore: true });
    expect((result.body as { matches: unknown[] }).matches).toHaveLength(100);
  });
});

describe("source trust boundaries and failures", () => {
  it("rejects malformed ranges and searches", async () => {
    const seed = seedAnalysis([{ path: "a.ts", contents: "one\ntwo\n" }]);
    for (const range of [
      { startLine: 0 },
      { startLine: 2, endLine: 1 },
      { startLine: 1, endLine: 402 },
      { startLine: 3, endLine: 4 },
      { startLine: 1.5 },
    ]) {
      expect((await callRange({ ...identity(seed, "a.ts"), ...range })).status).toBe(400);
    }
    for (const query of ["", "   ", "x".repeat(201)]) {
      expect((await callSearch({ ...identity(seed, "a.ts"), query })).status).toBe(400);
    }
  });

  it("fails closed for traversal, absolute, encoded, and unknown identities without leaking paths", async () => {
    const seed = seedAnalysis([{ path: "a.ts", contents: "one\n" }]);
    for (const fileId of ["../a.ts", "..\\a.ts", "..%2Fa.ts", path.resolve(seed.root, "a.ts"), "missing.ts"]) {
      const result = await callRange(identity(seed, fileId));
      expect(result.status).toBe(400);
      expect(result.raw).not.toContain(seed.root);
      expect(result.raw).not.toContain(seed.analysis.graph.repoPath);
    }
    expect((await callRange({ ...identity(seed, "a.ts"), analysisId: "b".repeat(64) })).status).toBe(400);
    expect((await callRange({ ...identity(seed, "a.ts"), repoKey: "local:E:/unknown" })).status).toBe(400);
  });

  it("returns 413 for oversized source", async () => {
    const seed = seedAnalysis([{ path: "huge.ts", contents: "x".repeat(600_001) }]);
    expect((await callRange(identity(seed, "huge.ts"))).status).toBe(413);
  });

  it("returns 422 for a missing or unreadable file", async () => {
    const seed = seedAnalysis([{ path: "a.ts", contents: "one\n" }]);
    fs.rmSync(path.join(seed.root, "a.ts"));
    expect((await callRange(identity(seed, "a.ts"))).status).toBe(422);
  });

  it("returns 409 instead of mixing an old graph with edited source", async () => {
    const seed = seedAnalysis([{ path: "a.ts", contents: "one\n" }]);
    fs.writeFileSync(path.join(seed.root, "a.ts"), "two\n");
    const changed = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(seed.root, "a.ts"), changed, changed);
    expect((await callRange(identity(seed, "a.ts"))).status).toBe(409);
  });
});
