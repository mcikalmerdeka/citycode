"use client";

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import {
  isAnalyzeResponse,
  isRecord,
  type AnalyzeRequest,
  type AnalyzeResponse,
} from "@/lib/analysis/contracts";
import { NDJSON_ACCEPT, isNdjsonContentType, parseNdjsonLine, readNdjsonLines } from "@/lib/progress";

import { ProgressStage, type PipelineStage } from "./ProgressStage";

export type { AnalyzeResponse } from "@/lib/analysis/contracts";
type ImportMode = "local" | "github";

async function analyze(
  request: AnalyzeRequest,
  onStage?: (stage: PipelineStage) => void,
): Promise<AnalyzeResponse> {
  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: NDJSON_ACCEPT },
    body: JSON.stringify(request),
  });

  if (response.ok && response.body !== null && isNdjsonContentType(response.headers.get("Content-Type"))) {
    let result: AnalyzeResponse | null = null;
    let lineError: string | null = null;
    for await (const line of readNdjsonLines(response.body)) {
      const event = parseNdjsonLine(line);
      if (event === null) continue;
      if (event.type === "progress") {
        onStage?.({
          stage: event.stage,
          detail: event.detail,
          processed: event.processed,
          total: event.total,
        });
      } else if (event.type === "error") {
        if (event.cancelled === true) throw new DOMException(event.error, "AbortError");
        throw new Error(event.error);
      } else if (isAnalyzeResponse(event.result)) {
        result = event.result;
      } else {
        lineError = "CityCode: the response did not match the expected shape";
      }
    }
    if (result !== null) return result;
    throw new Error(lineError ?? "Analysis failed — the response stream ended without a result");
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isAnalyzeResponse(body)) {
    if (isRecord(body) && typeof body.error === "string") throw new Error(body.error);
    throw new Error(`Analysis failed (${response.status})`);
  }
  return body;
}

export function ImportForm({ onSuccess }: { onSuccess: (data: AnalyzeResponse) => void }) {
  const [mode, setMode] = useState<ImportMode>("local");
  const [path, setPath] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [stage, setStage] = useState<PipelineStage | null>(null);
  const currentValue = mode === "local" ? path : repoUrl;
  const setValue = mode === "local" ? setPath : setRepoUrl;
  const mutation = useMutation({
    mutationFn: (request: AnalyzeRequest) => analyze(request, setStage),
    onSuccess: (data) => {
      setStage(null);
      onSuccess(data);
    },
    onError: () => setStage(null),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = currentValue.trim();
    if (trimmed.length === 0 || mutation.isPending) return;
    setStage(null);
    mutation.mutate(mode === "local" ? { source: "local", path: trimmed } : { source: "github", repoUrl: trimmed });
  };

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-2.5">
      <div className="flex gap-1" role="tablist" aria-label="Import source">
        {([["local", "Local folder"], ["github", "GitHub URL"]] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            disabled={mutation.isPending}
            onClick={() => setMode(value)}
            className="pill-button focus-ring flex-1 rounded-full px-2 py-1.5 text-xs disabled:opacity-40"
          >
            {label}
          </button>
        ))}
      </div>
      <label htmlFor="import-path" className="eyebrow block">
        {mode === "local" ? "Local folder path" : "GitHub repo URL"}
      </label>
      <input
        id="import-path"
        type="text"
        value={currentValue}
        onChange={(event) => setValue(event.target.value)}
        placeholder={mode === "local" ? "E:/repos/my-project" : "https://github.com/owner/repo"}
        autoComplete="off"
        spellCheck={false}
        disabled={mutation.isPending}
        className="focus-ring w-full rounded-full border border-[var(--border)] bg-[var(--paper)] px-3.5 py-1.5 font-mono text-xs text-[var(--ink)] transition-colors placeholder:text-[var(--ink-secondary)] focus:border-[var(--ink-secondary)] disabled:opacity-50"
      />
      <button
        type="submit"
        disabled={mutation.isPending || currentValue.trim().length === 0}
        className="focus-ring w-full rounded-full bg-[var(--accent)] py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {mutation.isPending ? "Building city…" : "Build city"}
      </button>
      {mutation.isPending ? <ProgressStage stage={stage} /> : null}
      {mutation.isError && mutation.error ? (
        <p role="alert" className="text-xs leading-relaxed text-[#C05B4A]">{mutation.error.message}</p>
      ) : null}
    </form>
  );
}
