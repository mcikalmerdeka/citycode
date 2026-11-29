export type SceneDetailTier = "full" | "reduced" | "minimal";

export const DETAIL_THRESHOLDS = {
  fullMaxBuildings: 400,
  reducedMaxBuildings: 900,
} as const;

/** Deterministic quality tiers; interaction and source/status information never degrade. */
export function sceneDetailTier(buildingCount: number): SceneDetailTier {
  if (!Number.isFinite(buildingCount) || buildingCount <= DETAIL_THRESHOLDS.fullMaxBuildings) {
    return "full";
  }
  return buildingCount <= DETAIL_THRESHOLDS.reducedMaxBuildings ? "reduced" : "minimal";
}
