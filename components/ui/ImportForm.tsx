"use client";

import { useState, type FormEvent } from "react";

import type { AnalyzeRequest } from "@/lib/analysis/contracts";

type ImportMode = "local" | "github";

interface ImportFormProps {
  busy: boolean;
  error: string | null;
  onSubmit: (request: AnalyzeRequest) => void;
}

export function ImportForm({ busy, error, onSubmit }: ImportFormProps) {
  const [mode, setMode] = useState<ImportMode>("local");
  const [path, setPath] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const currentValue = mode === "local" ? path : repoUrl;
  const setValue = mode === "local" ? setPath : setRepoUrl;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = currentValue.trim();
    if (trimmed.length === 0 || busy) return;
    onSubmit(mode === "local" ? { source: "local", path: trimmed } : { source: "github", repoUrl: trimmed });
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
            disabled={busy}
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
        disabled={busy}
        className="focus-ring w-full rounded-full border border-[var(--border)] bg-[var(--paper)] px-3.5 py-1.5 font-mono text-xs text-[var(--ink)] transition-colors placeholder:text-[var(--ink-secondary)] focus:border-[var(--ink-secondary)] disabled:opacity-50"
      />
      <button
        type="submit"
        disabled={busy || currentValue.trim().length === 0}
        className="focus-ring w-full rounded-full bg-[var(--accent)] py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Building city…" : "Build city"}
      </button>
      {error !== null ? (
        <p role="alert" className="text-xs leading-relaxed text-[#C05B4A]">{error}</p>
      ) : null}
    </form>
  );
}
