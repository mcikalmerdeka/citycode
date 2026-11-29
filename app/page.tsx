"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

import { GuidanceModal } from "@/components/ui/GuidanceModal";
import { useAnalysisSession } from "@/components/ui/useAnalysisSession";
import { WorkbenchShell } from "@/components/workspace/WorkbenchShell";
import { useCityStore } from "@/lib/store";

const CityScene = dynamic(
  () => import("@/components/city/CityScene").then((mod) => mod.CityScene),
  { ssr: false },
);

export default function Home() {
  const session = useAnalysisSession();
  const compareMode = useCityStore((state) => state.compareMode);
  const [guidanceOpen, setGuidanceOpen] = useState(false);
  const closeGuidance = useCallback(() => setGuidanceOpen(false), []);
  const { result } = session;

  return (
    <>
      <WorkbenchShell
        key={result?.analysisId ?? "empty"}
        session={session}
        city={result === null ? null : (
          <CityScene
            layout={result.layout}
            changeSet={compareMode === "static" ? null : (result.changeSet ?? null)}
          />
        )}
        onOpenGuide={() => setGuidanceOpen(true)}
        guidanceOpen={guidanceOpen}
      />
      {result !== null ? (
        <GuidanceModal
          key={result.analysisId}
          repoKey={result.repoKey}
          analysisId={result.analysisId}
          open={guidanceOpen}
          onClose={closeGuidance}
        />
      ) : null}
    </>
  );
}
