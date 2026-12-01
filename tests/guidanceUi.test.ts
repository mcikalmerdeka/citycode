import { describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

import { DEFAULT_LLM_MODEL, LLM_MODELS } from "../lib/llm/models";
import { GuidanceNarration, ModelPicker } from "../components/ui/GuidanceSections";
import { GuidanceModal } from "../components/ui/GuidanceModal";
import { GuidedPlayerSection } from "../components/ui/DemoPlayer";

/* Same verification strategy as ui-restyle.test.ts: the vitest suite runs in
 * a node environment with no @testing-library, so presentational pieces are
 * rendered statically and the modal's data wiring is asserted on source. */

const modalSource = readFileSync(path.join(process.cwd(), "components/ui/GuidanceModal.tsx"), "utf8");

function picker(overrides: Partial<Parameters<typeof ModelPicker>[0]> = {}) {
  return createElement(ModelPicker, {
    models: LLM_MODELS,
    selected: DEFAULT_LLM_MODEL,
    onSelect: () => {},
    busy: false,
    error: null,
    regenerate: false,
    onConfirm: () => {},
    onCancel: undefined,
    ...overrides,
  });
}

/** renderToStaticMarkup escapes apostrophes as &#x27; — normalize for content assertions. */
function decodeEntities(html: string): string {
  return html.replace(/&#x27;/g, "'");
}

describe("ModelPicker markup", () => {
  it("renders every registry model as a card with its provider, plus a generate button", () => {
    const html = decodeEntities(renderToStaticMarkup(picker()));
    for (const model of LLM_MODELS) {
      expect(html).toContain(model.label);
      expect(html).toContain(model.provider);
      expect(html).toContain(model.blurb);
    }
    expect(html).toContain("Generate");
  });

  it("marks the preselected model with aria-pressed and the others as released", () => {
    const html = renderToStaticMarkup(picker({ selected: "claude-haiku-5-5" }));
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
  });

  it("disables everything while generating and surfaces route errors", () => {
    const html = decodeEntities(renderToStaticMarkup(picker({ busy: true, error: "ANTHROPIC_API_KEY is not set" })));
    expect((html.match(/disabled(?==|>| )/g) ?? []).length).toBeGreaterThan(0);
    expect(html).toContain("ANTHROPIC_API_KEY is not set");
    expect(html).toContain("alert");
  });

  it("in regenerate mode the confirm button says Regenerate and a Back affordance exists", () => {
    const html = renderToStaticMarkup(picker({ regenerate: true, onCancel: () => {} }));
    expect(html).toContain("Regenerate");
    expect(html).toContain("Back");
  });
});

describe("GuidanceModal wiring (source assertions)", () => {
  it("probes cache-only before generating, so a cached guide skips the picker", () => {
    expect(modalSource).toContain('queryKey: ["guide-probe", analysisId]');
    expect(modalSource).toContain("{ repoKey, analysisId, probe: true }");
  });

  it("sends the session model with the guide, trace, and ask requests", () => {
    expect(modalSource).toContain("fetchGuide(repoKey, analysisId, modelId)");
    expect(modalSource).toContain("postForData(\"/api/guidance/workflow\", { repoKey, analysisId, workflowId, model }");
    expect(modalSource).toContain("{ repoKey, analysisId, question, model }");
  });

  it("names the generating model on the chip and defaults the picker to the shared default model", () => {
    expect(modalSource).toContain("DEFAULT_LLM_MODEL");
    expect(modalSource).toContain("guideModelId");
  });
});

describe("guidance revision and source honesty", () => {
  it("renders a cached guide for its analysis revision with shared dialog focus semantics", () => {
    const analysisId = "a".repeat(64);
    const client = new QueryClient();
    client.setQueryData(["guide-probe", analysisId], {
      cached: true,
      guide: {
        identity: "cached repo identity",
        workflows: [],
        features: [],
        readingPath: [],
        dataFlow: "cached data flow",
        model: DEFAULT_LLM_MODEL,
      },
    });
    const html = renderToStaticMarkup(createElement(
      QueryClientProvider,
      { client },
      createElement(GuidanceModal, {
        repoKey: "local:E:/fixture",
        analysisId,
        open: true,
        onClose: () => {},
      }),
    ));

    expect(html).toContain("cached repo identity");
    expect(html).toContain("cached data flow");
    expect(html).not.toContain("Choose a model");
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("data-dialog-heading");
  });

  it("labels AI narration separately from the graph-checked file and line range", () => {
    const html = renderToStaticMarkup(createElement(GuidanceNarration, {
      narration: "The request reaches this function.",
      fileId: "src/a.ts",
      startLine: 4,
      endLine: 8,
    }));

    expect(html).toContain("AI-generated explanation");
    expect(html).toContain("The request reaches this function.");
    expect(html).toContain("Graph-checked file/range");
    expect(html).toContain("src/a.ts");
    expect(html).toContain("L4–8");
  });
});

describe("DemoPlayer dock layout", () => {
  it("renders without the legacy floating translation that crops docked content", () => {
    const html = renderToStaticMarkup(createElement(GuidedPlayerSection, null, "Docked guidance"));
    const section = html.match(/<section aria-label="Guided demo player"[^>]*>/)?.[0];
    expect(section).toBeDefined();
    expect(html).toContain("Docked guidance");
    expect(section).toContain("relative");
    expect(section).not.toContain("absolute");
    expect(section).not.toContain("-translate-x-1/2");
  });
});
