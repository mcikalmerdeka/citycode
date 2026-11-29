"use client";

import { useState } from "react";

import type { AnalyzeResponse } from "@/lib/analysis/contracts";
import { useFlowStore, type FlowStep } from "@/lib/guidance/flowStore";
import { useCityStore } from "@/lib/store";

import { CompareDetails, type CompareQueries } from "../ui/CompareBar";
import { GuidanceNarration } from "../ui/GuidanceSections";
import { InspectPanel } from "../ui/InspectPanel";
import { SourceViewer } from "../ui/SourceViewer";

type WorkspaceTab = "code" | "details";

interface FileWorkspaceProps {
  result: AnalyzeResponse;
  selectedId: string | null;
  initialTab?: WorkspaceTab;
  guidedStep?: FlowStep;
  compare?: CompareQueries;
  onOpenCode?: (fileId: string, startLine: number) => void;
  onReanalyze?: () => void;
}

const noop = () => {};

export function FileWorkspace({
  result,
  selectedId,
  initialTab = "code",
  guidedStep,
  compare,
  onOpenCode,
  onReanalyze = noop,
}: FileWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [requestedLine, setRequestedLine] = useState<number | undefined>();
  const flow = useFlowStore((state) => state.flow);
  const flowIndex = useFlowStore((state) => state.index);
  const showGuidedCode = useFlowStore((state) => state.showCode);
  const compareMode = useCityStore((state) => state.compareMode);
  const select = useCityStore((state) => state.select);
  const requestFocus = useCityStore((state) => state.requestFocus);
  const storeGuidedStep = flow !== null && showGuidedCode ? flow.steps[Math.min(flowIndex, flow.steps.length - 1)] : undefined;
  const activeGuidedStep = guidedStep ?? storeGuidedStep;
  const activeFileId = activeGuidedStep?.fileId ?? selectedId;
  const activeFile = result.graph.files.find((file) => file.id === activeFileId);

  const openCode = (fileId: string, startLine: number): void => {
    setRequestedLine(startLine);
    setActiveTab("code");
    onOpenCode?.(fileId, startLine);
  };
  const openFullFile = (fileId: string, startLine: number): void => {
    if (useFlowStore.getState().flow !== null && useFlowStore.getState().showCode) {
      useFlowStore.getState().toggleCode();
    }
    select(fileId);
    requestFocus(fileId);
    openCode(fileId, startLine);
  };
  const selectTab = (tab: WorkspaceTab): void => {
    if (tab === "details" && useFlowStore.getState().flow !== null && useFlowStore.getState().showCode) {
      useFlowStore.getState().toggleCode();
    }
    setActiveTab(tab);
  };

  return (
    <section aria-label="File workspace" className="file-workspace">
      <header className="workspace-section-header">
        <div>
          <p className="eyebrow">File workspace</p>
          <div role="tablist" aria-label="File workspace view" className="workspace-tabs">
            {(["code", "details"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => selectTab(tab)}
                className="focus-ring"
              >{tab === "code" ? "Code" : "Details"}</button>
            ))}
          </div>
        </div>
      </header>
      {compareMode !== "static" && compare !== undefined ? (
        <CompareDetails
          mode={compareMode}
          changeQuery={compare.changeQuery}
          summaryQuery={compare.summaryQuery}
        />
      ) : null}
      <div className="file-workspace-content">
        {activeGuidedStep !== undefined ? (
          <div className="guided-source-workspace">
            <GuidanceNarration
              narration={activeGuidedStep.narration}
              fileId={activeGuidedStep.fileId}
              startLine={activeGuidedStep.startLine}
              endLine={activeGuidedStep.endLine}
            />
            <SourceViewer
              key={`${activeGuidedStep.fileId}:${activeGuidedStep.startLine ?? 0}`}
              mode="guided"
              repoKey={result.repoKey}
              analysisId={result.analysisId}
              fileId={activeGuidedStep.fileId}
              excerpt={activeGuidedStep.excerpt}
              startLine={activeGuidedStep.startLine}
              endLine={activeGuidedStep.endLine}
              onReanalyze={onReanalyze}
              onOpenFullFile={openFullFile}
            />
          </div>
        ) : activeTab === "details" ? (
          <InspectPanel
            graph={result.graph}
            repoKey={result.repoKey}
            analysisId={result.analysisId}
            fileId={selectedId}
            onOpenCode={openCode}
          />
        ) : selectedId === null ? (
          <p className="workspace-empty">Select a building or file to read its source.</p>
        ) : activeFile === undefined ? (
          <p role="alert" className="workspace-empty">Source is unavailable because this file is not in the current graph revision.</p>
        ) : (
          <SourceViewer
            key={`${result.analysisId}:${selectedId}:${requestedLine ?? 0}`}
            mode="full"
            repoKey={result.repoKey}
            analysisId={result.analysisId}
            fileId={selectedId}
            functions={activeFile.functions}
            initialLine={requestedLine}
            onReanalyze={onReanalyze}
          />
        )}
      </div>
    </section>
  );
}
