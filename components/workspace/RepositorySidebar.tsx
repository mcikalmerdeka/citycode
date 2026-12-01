"use client";

import { AnalysisTracker } from "./AnalysisTracker";
import { FileTree } from "../ui/FileTree";
import type { AnalysisSession } from "../ui/useAnalysisSession";

interface RepositorySidebarProps {
  session: AnalysisSession;
  onClose?: () => void;
}

export function RepositorySidebar({ session, onClose }: RepositorySidebarProps) {
  const { result, request, history, status, error, startedAt } = session;
  if (result === null) return null;
  const source = result.graph.source === "local" ? "Local folder" : "GitHub clone";
  const showTracker = request !== null && (history.length > 0 || error !== null || status === "analyzing");

  return (
    <aside aria-label="Repository explorer" className="repository-sidebar">
      <section className="repository-summary">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="eyebrow">Repository</p>
            <h2 className="repository-name">{result.graph.repoPath.split(/[\\/]/).filter(Boolean).at(-1) ?? result.graph.repoPath}</h2>
          </div>
          <div className="provenance-badges" aria-label="Analysis provenance">
            {result.fromCache === true ? <span className="provenance-badge">cached</span> : null}
            {result.skim === true ? <span className="provenance-badge">skim</span> : null}
          </div>
        </div>
        <p className="repository-path" title={result.graph.repoPath}>{result.graph.repoPath}</p>
        <div className="repository-revision">
          <span>{source}</span>
          <span className="font-mono">{result.graph.headSha?.slice(0, 7) ?? "no git HEAD"}</span>
        </div>
      </section>

      {showTracker ? (
        <div className="sidebar-analysis">
          <AnalysisTracker
            request={request}
            history={history}
            status={status}
            result={result}
            error={error}
            startedAt={startedAt}
            onCancel={session.cancel}
            onRetry={session.reanalyze}
          />
        </div>
      ) : null}

      {result.warnings.length > 0 ? (
        <details className="repository-warnings" open={result.warnings.length <= 3}>
          <summary>{result.warnings.length} warnings</summary>
          <ul>
            {result.warnings.map((warning) => (
              <li key={`${warning.path}:${warning.message}`}>
                <span className="font-mono">{warning.path}</span> — {warning.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="repository-tree">
        <FileTree
          key={result.analysisId}
          graph={result.graph}
          changeSet={result.changeSet ?? null}
          onClose={onClose}
        />
      </div>
    </aside>
  );
}
