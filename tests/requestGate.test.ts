import { afterEach, describe, expect, it, vi } from "vitest";

import { AnalysisRequestGate } from "../lib/analysis/requestGate";
import { AnalysisSessionController } from "../components/ui/useAnalysisSession";
import { useFlowStore } from "../lib/guidance/flowStore";
import { useCityStore } from "../lib/store";
import { makeAnalysisResponse, makeCompareAnalysisResponse } from "./helpers/analysis";

const sessions: AnalysisSessionController[] = [];

function makeSession(): AnalysisSessionController {
  const session = new AnalysisSessionController();
  sessions.push(session);
  return session;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions.length = 0;
  vi.unstubAllGlobals();
  useCityStore.setState({
    selectedId: null,
    hoveredId: null,
    compareMode: "static",
    focusRequest: null,
    frameRequest: null,
    resetViewRequest: 0,
  });
  useFlowStore.getState().stop();
});

describe("AnalysisRequestGate", () => {
  it("makes only the latest begun request current and aborts its predecessor", () => {
    const gate = new AnalysisRequestGate();
    const first = gate.begin();

    expect(gate.isCurrent(first.id)).toBe(true);
    expect(first.signal.aborted).toBe(false);

    const second = gate.begin();

    expect(first.signal.aborted).toBe(true);
    expect(gate.isCurrent(first.id)).toBe(false);
    expect(second.signal.aborted).toBe(false);
    expect(gate.isCurrent(second.id)).toBe(true);
    expect(second.id).toBeGreaterThan(first.id);
  });

  it("lets an old cancellation abort only its own request, never the newer one", () => {
    const gate = new AnalysisRequestGate();
    const first = gate.begin();
    const second = gate.begin();

    gate.cancel(first.id);

    expect(second.signal.aborted).toBe(false);
    expect(gate.isCurrent(second.id)).toBe(true);

    gate.cancel(second.id);

    expect(second.signal.aborted).toBe(true);
    expect(gate.isCurrent(second.id)).toBe(false);
  });

  it("does not run a stale result applier in the just-before-success race", () => {
    const gate = new AnalysisRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    const staleApplier = vi.fn();
    const currentApplier = vi.fn();

    expect(gate.apply(first.id, staleApplier)).toBe(false);
    expect(staleApplier).not.toHaveBeenCalled();

    expect(gate.apply(second.id, currentApplier)).toBe(true);
    expect(currentApplier).toHaveBeenCalledOnce();
  });

  it("does not apply a cancelled request and disposes idempotently", () => {
    const gate = new AnalysisRequestGate();
    const request = gate.begin();
    const applier = vi.fn();

    gate.cancel(request.id);
    gate.dispose();
    gate.dispose();

    expect(request.signal.aborted).toBe(true);
    expect(gate.apply(request.id, applier)).toBe(false);
    expect(applier).not.toHaveBeenCalled();
  });
});

describe("AnalysisSessionController", () => {
  it("resets repository context for fresh success but preserves it for compare application", async () => {
    const response = makeAnalysisResponse();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(response)));
    const session = makeSession();
    useCityStore.setState({ selectedId: "old.ts", hoveredId: "old.ts", compareMode: "workdir" });
    useCityStore.getState().requestFocus("old.ts");
    useFlowStore.getState().start({
      kind: "tour",
      title: "Old tour",
      subtitle: "Old repository",
      steps: [{ fileId: "old.ts", title: "Old", narration: "Old narration" }],
    });

    await expect(session.analyze({ source: "local", path: "E:/fixture" })).resolves.toBe(true);

    expect(session.getSnapshot().result).toEqual(response);
    expect(session.getSnapshot().status).toBe("ready");
    expect(useCityStore.getState()).toMatchObject({
      selectedId: null,
      hoveredId: null,
      compareMode: "static",
      focusRequest: null,
      frameRequest: null,
      resetViewRequest: 1,
    });
    expect(useFlowStore.getState().flow).toBeNull();

    useCityStore.setState({ selectedId: "src/a.ts", compareMode: "prev" });
    useFlowStore.getState().start({
      kind: "tour",
      title: "Current tour",
      subtitle: "Current repository",
      steps: [{ fileId: "src/a.ts", title: "Current", narration: "Current narration" }],
    });
    const compare = makeCompareAnalysisResponse();

    const beforeCompare = session.getSnapshot().result;
    expect(session.applyCompareResult(compare)).toBe(true);
    expect(session.getSnapshot().result?.changeSet).toEqual(compare.changeSet);
    expect(session.getSnapshot().result?.graph).toBe(beforeCompare?.graph);
    expect(useCityStore.getState().selectedId).toBe("src/a.ts");
    expect(useCityStore.getState().compareMode).toBe("prev");
    expect(useFlowStore.getState().flow?.title).toBe("Current tour");

    const beforeMismatch = session.getSnapshot().result;
    expect(session.applyCompareResult({ ...compare, analysisId: "b".repeat(64) })).toBe(false);
    expect(session.getSnapshot().result).toBe(beforeMismatch);
  });

  it("ignores an older success that arrives after the replacement succeeds", async () => {
    const firstResponse = deferred<Response>();
    const secondResponse = deferred<Response>();
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockReturnValueOnce(firstResponse.promise).mockReturnValueOnce(secondResponse.promise);
    vi.stubGlobal("fetch", fetchMock);
    const session = makeSession();
    const replacement = { ...makeAnalysisResponse(), analysisId: "b".repeat(64) };

    const firstRun = session.analyze({ source: "local", path: "E:/first" });
    const secondRun = session.analyze({ source: "local", path: "E:/second" });
    secondResponse.resolve(Response.json(replacement));
    await expect(secondRun).resolves.toBe(true);
    firstResponse.resolve(Response.json(makeAnalysisResponse()));

    await expect(firstRun).resolves.toBe(false);
    expect(session.getSnapshot().result?.analysisId).toBe("b".repeat(64));
  });

  it("cancels back to the prior city without an error and never applies the late result", async () => {
    const original = makeAnalysisResponse();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(original)));
    const session = makeSession();
    await session.analyze({ source: "local", path: "E:/fixture" });

    const pendingResponse = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => pendingResponse.promise));
    const pendingRun = session.analyze({ source: "local", path: "E:/replacement" });
    session.cancel();

    expect(session.getSnapshot()).toMatchObject({ result: original, status: "ready", error: null });
    pendingResponse.resolve(Response.json({ ...original, analysisId: "b".repeat(64) }));
    await expect(pendingRun).resolves.toBe(false);
    expect(session.getSnapshot().result).toEqual(original);
  });

  it("keeps the prior city and latest request usable after a network failure", async () => {
    const original = makeAnalysisResponse();
    const retryResult = { ...original, analysisId: "b".repeat(64) };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(original)));
    const session = makeSession();
    await session.analyze({ source: "local", path: "E:/fixture" });

    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    fetchMock.mockResolvedValueOnce(Response.json(retryResult));
    vi.stubGlobal("fetch", fetchMock);

    await expect(session.analyze({ source: "local", path: "E:/latest" })).resolves.toBe(false);
    expect(session.getSnapshot()).toMatchObject({ result: original, status: "ready", error: "network down" });

    await expect(session.reanalyze()).resolves.toBe(true);
    expect(session.getSnapshot().result).toEqual(retryResult);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { path?: string };
    expect(retryBody.path).toBe("E:/latest");
  });

  it("records real streamed progress events in order", async () => {
    const response = makeAnalysisResponse();
    const stream = [
      JSON.stringify({ type: "progress", stage: "checking-cache" }),
      JSON.stringify({ type: "progress", stage: "parsing", processed: 1, total: 2 }),
      JSON.stringify({ type: "result", result: response }),
      "",
    ].join("\n");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    })));
    const session = makeSession();

    await expect(session.analyze({ source: "local", path: "E:/fixture" })).resolves.toBe(true);

    expect(session.getSnapshot().history).toEqual([
      { stage: "checking-cache" },
      { stage: "parsing", processed: 1, total: 2 },
    ]);
  });
});
