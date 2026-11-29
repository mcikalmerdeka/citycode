"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  fetchAnalyzeStream,
  type AnalyzeRequest,
  type AnalyzeResponse,
} from "@/lib/analysis/contracts";
import { AnalysisRequestGate } from "@/lib/analysis/requestGate";
import { useFlowStore } from "@/lib/guidance/flowStore";
import { useCityStore } from "@/lib/store";

import type { PipelineStage } from "./ProgressStage";

export type AnalysisSessionStatus = "idle" | "analyzing" | "ready" | "error";

export interface AnalysisSessionSnapshot {
  result: AnalyzeResponse | null;
  status: AnalysisSessionStatus;
  history: readonly PipelineStage[];
  error: string | null;
  request: AnalyzeRequest | null;
  startedAt: number | null;
}

export interface AnalysisSession extends AnalysisSessionSnapshot {
  analyze: (request: AnalyzeRequest) => Promise<boolean>;
  cancel: () => void;
  reanalyze: () => Promise<boolean>;
  applyCompareResult: (data: AnalyzeResponse) => boolean;
}

const INITIAL_SNAPSHOT: AnalysisSessionSnapshot = {
  result: null,
  status: "idle",
  history: [],
  error: null,
  request: null,
  startedAt: null,
};

function resetRepositoryContext(): void {
  useCityStore.setState({
    selectedId: null,
    hoveredId: null,
    compareMode: "static",
    focusRequest: null,
    frameRequest: null,
  });
  useCityStore.getState().requestResetView();
  useFlowStore.getState().stop();
}

function isCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Analysis failed";
}

/** Framework-independent session core; the hook below only provides React state/subscription lifetime. */
export class AnalysisSessionController {
  private readonly gate = new AnalysisRequestGate();
  private readonly listeners = new Set<() => void>();
  private snapshot: AnalysisSessionSnapshot = INITIAL_SNAPSHOT;
  private lastRequest: AnalyzeRequest | null = null;
  private activeId: number | null = null;

  getSnapshot = (): AnalysisSessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  analyze = async (request: AnalyzeRequest): Promise<boolean> => {
    const ticket = this.gate.begin();
    this.activeId = ticket.id;
    this.lastRequest = request;
    this.setState({
      request,
      status: "analyzing",
      history: [],
      error: null,
      startedAt: Date.now(),
    });

    try {
      const data = await fetchAnalyzeStream(request, ticket.signal, (event) => {
        this.gate.apply(ticket.id, () => this.recordProgress(ticket.id, event));
      });
      return this.gate.apply(ticket.id, () => {
        this.activeId = null;
        resetRepositoryContext();
        this.setState({ result: data, status: "ready", error: null, startedAt: null });
      });
    } catch (error) {
      return this.handleFailure(ticket.id, error);
    }
  };

  cancel = (): void => {
    if (this.activeId === null) return;
    this.gate.cancel(this.activeId);
    this.activeId = null;
    this.setState({ status: this.idleStatus(), error: null, startedAt: null });
  };

  reanalyze = (): Promise<boolean> => {
    return this.lastRequest === null ? Promise.resolve(false) : this.analyze(this.lastRequest);
  };

  applyCompareResult = (data: AnalyzeResponse): boolean => {
    const current = this.snapshot.result;
    if (current === null || current.analysisId !== data.analysisId || data.changeSet === undefined) {
      return false;
    }
    this.setState({ result: { ...current, changeSet: data.changeSet } });
    return true;
  };

  dispose(): void {
    this.gate.dispose();
    this.activeId = null;
    this.listeners.clear();
  }

  private recordProgress(id: number, event: { stage: PipelineStage["stage"]; detail?: string; processed?: number; total?: number }): void {
    if (this.activeId !== id) return;
    const stage: PipelineStage = {
      stage: event.stage,
      ...(event.detail !== undefined ? { detail: event.detail } : {}),
      ...(event.processed !== undefined && event.total !== undefined
        ? { processed: event.processed, total: event.total }
        : {}),
    };
    this.setState({ history: [...this.snapshot.history, stage] });
  }

  private handleFailure(id: number, error: unknown): boolean {
    if (this.activeId !== id) return false;
    if (isCancellation(error)) {
      this.gate.cancel(id);
      this.activeId = null;
      this.setState({ status: this.idleStatus(), error: null, startedAt: null });
      return false;
    }
    this.gate.apply(id, () => {
      this.activeId = null;
      this.setState({
        status: this.snapshot.result === null ? "error" : "ready",
        error: errorMessage(error),
        startedAt: null,
      });
    });
    return false;
  }

  private idleStatus(): AnalysisSessionStatus {
    return this.snapshot.result === null ? "idle" : "ready";
  }

  private setState(patch: Partial<AnalysisSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}

export function useAnalysisSession(): AnalysisSession {
  const [controller] = useState(() => new AnalysisSessionController());
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useEffect(() => () => controller.dispose(), [controller]);

  return useMemo(() => ({
    ...snapshot,
    analyze: controller.analyze,
    cancel: controller.cancel,
    reanalyze: controller.reanalyze,
    applyCompareResult: controller.applyCompareResult,
  }), [controller, snapshot]);
}
