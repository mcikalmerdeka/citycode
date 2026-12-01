"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type UIEvent,
} from "react";

import type { CodeExcerpt } from "@/lib/guidance/types";
import { languageOf, tokenizeLine, type CodeLanguage, type TokenKind } from "@/lib/guidance/syntax";
import type { SymbolDef } from "@/lib/types";

import {
  centeredSourceRange,
  SourceHttpError,
  sourceDisplayRows,
  useSourceFile,
  useSourceSearch,
  rememberSourceScroll,
  rememberedSourceScroll,
  type LineRange,
  type SourceDisplayRow,
} from "./useSourceFile";

const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: "",
  comment: "italic text-[#8A8F98]",
  string: "text-[#2F7D5B]",
  keyword: "text-[#9B4A8F]",
  number: "text-[#B05F2D]",
};

interface BaseSourceViewerProps {
  repoKey: string;
  analysisId: string;
  fileId: string;
  onReanalyze: () => void;
}

export type SourceViewerProps = BaseSourceViewerProps & (
  | { mode: "full"; functions: SymbolDef[]; initialLine?: number }
  | {
      mode: "guided";
      excerpt?: CodeExcerpt;
      startLine?: number;
      endLine?: number;
      follow?: boolean;
      onOpenFullFile?: (fileId: string, startLine: number) => void;
    }
);

export function SourceLines({
  rows,
  language,
  activeStart,
  activeEnd,
  onLoadRange,
}: {
  rows: SourceDisplayRow[];
  language: CodeLanguage;
  activeStart?: number;
  activeEnd?: number;
  onLoadRange: (range: LineRange) => void;
}) {
  return (
    <div className="source-lines" role="rowgroup" aria-label="Source code">
      {rows.map((row) => {
        if (row.kind === "gap") {
          return (
            <button
              key={`gap:${row.startLine}:${row.endLine}`}
              type="button"
              onClick={() => onLoadRange(centeredSourceRange(row.startLine))}
              className="source-gap focus-ring"
            >
              Load lines {row.startLine}–{row.endLine}
            </button>
          );
        }
        const active = activeStart !== undefined && activeEnd !== undefined && row.line >= activeStart && row.line <= activeEnd;
        return (
          <div
            key={row.line}
            data-line={row.line}
            data-first-active={active && row.line === activeStart ? "" : undefined}
            className={`source-line ${active ? "is-active" : ""}`}
          >
            <span className="source-line-number">{row.line}</span>
            <code className="source-line-text">
              {row.text.length === 0 ? " " : tokenizeLine(row.text, language).map((token, index) => (
                <span key={index} className={TOKEN_CLASS[token.kind]}>{token.text}</span>
              ))}
            </code>
          </div>
        );
      })}
    </div>
  );
}

export function SourceErrorNotice({ error, onReanalyze }: { error: SourceHttpError; onReanalyze: () => void }) {
  const stale = error.status === 409;
  return (
    <div role="alert" className="source-error">
      <p className="source-error-title">
        {stale ? "Source changed after this analysis" : error.status === 413 ? "Source is too large to display" : "Source unavailable"}
      </p>
      <p>{stale ? "Reanalyze to rebuild the graph and read the edited file." : error.message}</p>
      {stale ? <button type="button" onClick={onReanalyze} className="pill-button focus-ring">Reanalyze</button> : null}
    </div>
  );
}

function guidedRequest(props: Extract<SourceViewerProps, { mode: "guided" }>): LineRange {
  if (props.excerpt !== undefined) {
    return {
      startLine: props.excerpt.startLine,
      endLine: props.excerpt.startLine + Math.max(0, props.excerpt.lines.length - 1),
    };
  }
  return centeredSourceRange(props.startLine ?? 1);
}

function previewRows(props: Extract<SourceViewerProps, { mode: "guided" }>): SourceDisplayRow[] {
  return props.excerpt?.lines.map((text, index) => ({
    kind: "line" as const,
    line: props.excerpt!.startLine + index,
    text,
  })) ?? [];
}

export function SourceViewer(props: SourceViewerProps) {
  const identity = { repoKey: props.repoKey, analysisId: props.analysisId, fileId: props.fileId };
  const source = useSourceFile(identity);
  const [pendingLine, setPendingLine] = useState<number | null>(
    props.mode === "full" ? (props.initialLine ?? null) : null,
  );
  const [symbolFilter, setSymbolFilter] = useState("");
  const [lineInput, setLineInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useSourceSearch(identity, props.mode === "full" ? activeQuery : "");
  const guided = props.mode === "guided" ? props : null;

  useEffect(() => {
    if (guided !== null) {
      source.loadRange(guidedRequest(guided));
    } else if (props.mode === "full" && props.initialLine !== undefined) {
      source.loadRange(centeredSourceRange(props.initialLine, source.totalLines));
    }
  }, [props.fileId, props.mode, guided?.excerpt, guided?.startLine]); // eslint-disable-line react-hooks/exhaustive-deps

  const orderedChunks = useMemo(
    () => [...source.chunks].sort((a, b) => a.startLine - b.startLine),
    [source.chunks],
  );
  const totalLines = source.totalLines ?? (guided?.excerpt !== undefined
    ? guided.excerpt.startLine + guided.excerpt.lines.length - 1
    : 0);
  const exactRows = sourceDisplayRows(orderedChunks, totalLines);
  const fallbackRows = guided === null ? [] : previewRows(guided);
  const exactLineSet = new Set(exactRows.flatMap((row) => row.kind === "line" ? [row.line] : []));
  const exactAvailable = guided === null
    ? exactLineSet.size > 0 || source.totalLines === 0
    : fallbackRows.every((row) => row.kind === "line" && exactLineSet.has(row.line));
  const usingPreview = guided !== null && !exactAvailable && fallbackRows.length > 0;
  const rows = usingPreview ? fallbackRows : exactRows;
  const typedError = source.error instanceof SourceHttpError ? source.error : null;
  const visibleError = typedError !== null && !usingPreview ? typedError : null;
  const activeStart = guided?.startLine;
  const activeEnd = guided?.endLine;

  const goToLine = (line: number): void => {
    const target = Math.max(1, source.totalLines === undefined ? line : Math.min(line, source.totalLines));
    setPendingLine(target);
    source.loadRange(centeredSourceRange(target, source.totalLines));
  };

  useEffect(() => {
    const box = scroller.current;
    if (box === null) return;
    const targetLine = pendingLine ?? (guided?.follow === false ? undefined : activeStart);
    const first = targetLine === undefined
      ? undefined
      : box.querySelector<HTMLElement>(`[data-line="${targetLine}"]`) ?? box.querySelector<HTMLElement>("[data-first-active]");
    if (first !== undefined && first !== null) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({
        top: Math.max(0, first.offsetTop - box.clientHeight * 0.28),
        behavior: reduce ? "auto" : "smooth",
      });
    } else if (targetLine === undefined && props.mode === "full") {
      box.scrollTop = rememberedSourceScroll(identity);
    }
  }, [orderedChunks, pendingLine, activeStart, props.fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = (event: UIEvent<HTMLDivElement>): void => {
    const box = event.currentTarget;
    rememberSourceScroll(identity, box.scrollTop);
    const first = orderedChunks[0];
    const last = orderedChunks.at(-1);
    if (box.scrollTop < 48 && first !== undefined) source.loadAdjacent(first, "previous");
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 48 && last !== undefined) {
      source.loadAdjacent(last, "next");
    }
  };

  const copyText = rows.flatMap((row) => row.kind === "line" ? [row.text] : []).join("\n");
  const canCopy = copyText.length > 0 && (guided === null || exactAvailable);
  const copy = async (): Promise<void> => {
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopyFeedback("Copied exact source");
    } catch {
      setCopyFeedback("Copy failed — select the source text manually");
    }
  };
  const submitSearch = (event: FormEvent): void => {
    event.preventDefault();
    setMatchIndex(0);
    setActiveQuery(searchInput.trim());
  };
  const matches = search.data?.matches ?? [];
  const activeMatch = matches.length === 0 ? undefined : matches[Math.min(matchIndex, matches.length - 1)]!;
  const filteredFunctions = props.mode === "full"
    ? props.functions.filter((fn) => fn.name.toLowerCase().includes(symbolFilter.trim().toLowerCase()))
    : [];

  return (
    <section className="source-viewer" aria-label={`Source: ${props.fileId}`}>
      <header className="source-header">
        <div className="source-breadcrumb"><span>Source</span><span>/</span><strong title={props.fileId}>{props.fileId}</strong></div>
        <div className="source-actions">
          <button type="button" onClick={() => void copy()} disabled={!canCopy} className="ghost-button focus-ring">
            {guided !== null && !exactAvailable ? "Copy disabled until exact source loads" : "Copy loaded lines"}
          </button>
          {guided?.onOpenFullFile !== undefined ? (
            <button
              type="button"
              onClick={() => guided.onOpenFullFile?.(props.fileId, activeStart ?? 1)}
              className="ghost-button focus-ring"
            >Open full file</button>
          ) : null}
        </div>
      </header>

      {props.mode === "full" ? (
        <div className="source-toolbar">
          <div className="source-symbol-controls">
            <input value={symbolFilter} onChange={(event) => setSymbolFilter(event.target.value)} placeholder="Filter symbols" aria-label="Filter symbols" />
            <select aria-label="Jump to symbol" value="" onChange={(event) => {
              const fn = props.functions.find((candidate) => candidate.startLine === Number(event.target.value));
              if (fn !== undefined) goToLine(fn.startLine);
            }}>
              <option value="">Jump to symbol</option>
              {filteredFunctions.map((fn) => <option key={`${fn.name}:${fn.startLine}`} value={fn.startLine}>{fn.name} · L{fn.startLine}</option>)}
            </select>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); goToLine(Number(lineInput)); }} className="source-line-jump">
            <input value={lineInput} onChange={(event) => setLineInput(event.target.value)} type="number" min={1} max={source.totalLines} aria-label="Go to line" placeholder="Go to line" />
          </form>
          <form onSubmit={submitSearch} className="source-search">
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} aria-label="Search file" placeholder="Search file" />
            <button type="submit" disabled={searchInput.trim().length === 0} className="ghost-button focus-ring">Search</button>
          </form>
        </div>
      ) : null}

      {activeQuery.length > 0 && props.mode === "full" ? (
        <div className="source-search-results" aria-live="polite">
          {search.isPending ? <span>Searching…</span> : search.isError ? <span>{search.error.message}</span> : (
            <>
              <span>{search.data?.matchCount ?? 0} matches{search.data?.hasMore ? " · first 100 shown" : ""}</span>
              <button type="button" disabled={matches.length === 0} onClick={() => {
                const next = (matchIndex - 1 + matches.length) % matches.length;
                setMatchIndex(next);
                goToLine(matches[next]!.line);
              }} className="ghost-button focus-ring">Previous</button>
              <button type="button" disabled={matches.length === 0} onClick={() => {
                const next = (matchIndex + 1) % matches.length;
                setMatchIndex(next);
                goToLine(matches[next]!.line);
              }} className="ghost-button focus-ring">Next</button>
              {activeMatch !== undefined ? <span>L{activeMatch.line}:{activeMatch.column}</span> : null}
            </>
          )}
        </div>
      ) : null}

      {visibleError !== null ? <SourceErrorNotice error={visibleError} onReanalyze={props.onReanalyze} /> : null}
      {usingPreview ? <p className="source-preview-note">Preview from the grounded trace · Loading exact source…</p> : null}
      {usingPreview && typedError !== null ? (
        <p role="alert" className="source-preview-note">Exact copy unavailable: {typedError.message}. The readable preview remains available.</p>
      ) : null}

      <div ref={scroller} onScroll={onScroll} aria-busy={source.isLoading} className="source-scroller">
        {source.isLoading && rows.length === 0 ? <p className="source-state">Loading exact source…</p> : null}
        {!source.isLoading && rows.length === 0 && source.totalLines === 0 && visibleError === null ? (
          <p className="source-state">This file is empty.</p>
        ) : null}
        {!source.isLoading && rows.length === 0 && source.totalLines !== 0 && visibleError === null ? (
          <p className="source-state">Source unavailable for this range.</p>
        ) : null}
        {rows.length > 0 ? (
          <SourceLines
            rows={rows}
            language={languageOf(props.fileId)}
            activeStart={activeStart}
            activeEnd={activeEnd}
            onLoadRange={(range) => source.loadRange(centeredSourceRange(range.startLine, source.totalLines))}
          />
        ) : null}
        {guided !== null && !exactAvailable && !usingPreview && typedError === null ? (
          <p className="source-state">Loading exact source…</p>
        ) : null}
      </div>
      {copyFeedback !== null ? <p className="source-copy-feedback" aria-live="polite">{copyFeedback}</p> : null}
    </section>
  );
}
