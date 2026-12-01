import { describe, expect, it } from "vitest";
import { LlmConfigError, getLlmClient, resetLlmClientCacheForTests } from "../lib/llm/client";
import {
  getCachedSummary,
  isExplained,
  rememberSummary,
} from "../lib/llm/graphCache";
import { buildExplainUserPrompt, EXPLAIN_SYSTEM_PROMPT } from "../lib/llm/prompts";
import type { CodeGraph, FileNode } from "../lib/types";

/* ------------------------------------------------------------------ *
 * LLM config (client.ts) — error path only; no network in unit tests.
 * ------------------------------------------------------------------ */

describe("LLM client configuration", () => {
  it("throws LlmConfigError when OPENAI_API_KEY is missing", () => {
    resetLlmClientCacheForTests();
    const previousKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      expect(() => getLlmClient()).toThrow(LlmConfigError);
    } finally {
      if (previousKey !== undefined) process.env.OPENAI_API_KEY = previousKey;
      resetLlmClientCacheForTests();
    }
  });
});

/* ------------------------------------------------------------------ *
 * Graph store + summary cache (graphCache.ts)
 * ------------------------------------------------------------------ */

function fakeGraph(): CodeGraph {
  return {
    files: [
      {
        id: "src/a.ts",
        path: "src/a.ts",
        loc: 12,
        language: "typescript",
        functions: [{ name: "f", startLine: 1, endLine: 3 }],
        externalImports: [],
        unresolvedImports: [],
      },
    ],
    edges: [{ fromId: "src/b.ts", toId: "src/a.ts", symbol: "f" }],
    headSha: "abc123",
    repoPath: "E:/repos/demo",
    source: "local",
  };
}

describe("summary cache", () => {
  const analysisId = "a".repeat(64);
  const otherAnalysisId = "b".repeat(64);
  const file = "src/a.ts";

  it("keys explanations by analysis revision and file", () => {
    expect(isExplained(analysisId, file)).toBe(false);
    rememberSummary(analysisId, file, "does things");
    expect(isExplained(analysisId, file)).toBe(true);
    expect(getCachedSummary(analysisId, file)).toBe("does things");
    expect(isExplained(otherAnalysisId, file)).toBe(false);

    rememberSummary(otherAnalysisId, file, "new revision");
    expect(getCachedSummary(otherAnalysisId, file)).toBe("new revision");
  });
});

/* ------------------------------------------------------------------ *
 * Prompt building (prompts.ts)
 * ------------------------------------------------------------------ */

describe("explain prompts", () => {
  it("includes path, size, functions, and both link directions", () => {
    const graph: CodeGraph = fakeGraph();
    const file: FileNode = graph.files[0];
    const prompt = buildExplainUserPrompt(graph, file);
    expect(prompt).toContain("File path: src/a.ts");
    expect(prompt).toContain("Lines of code: 12");
    expect(prompt).toContain("f (lines 1-3)");
    expect(prompt).toContain("Imported by: src/b.ts");
    expect(prompt).toContain("Imports (repo-internal): (none)");
  });

  it("caps long lists in the prompt", () => {
    const graph = fakeGraph();
    const file: FileNode = {
      ...graph.files[0],
      functions: Array.from({ length: 60 }, (_, i) => ({
        name: `fn${i}`,
        startLine: i + 1,
        endLine: i + 2,
      })),
      externalImports: [],
    };
    const prompt = buildExplainUserPrompt(graph, file);
    expect(prompt).toContain("+20 more"); // 60 functions − 40 shown = "+20 more"
    expect(prompt).not.toContain("fn59");
  });

  it("has a plain-English system prompt without markdown demands", () => {
    expect(EXPLAIN_SYSTEM_PROMPT).toContain("plain English");
  });
});
