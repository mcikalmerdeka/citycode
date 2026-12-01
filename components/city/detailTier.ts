/**
 * Fixed, deterministic detail policy — never FPS/device heuristics:
 * - full (0–400): façade extras, 80/40/60 lamp/bench/planter caps, 350 rain points, shadows.
 * - reduced (401–900): no façade/furniture extras, 150 rain points, shadows retained.
 * - minimal (901+): no rain or building shadow casting; interaction remains intact.
 * Adjust optional-effect constants only after same-scene frame-pacing profiles;
 * picking, selection, compare colors, and guided flow are never degradation levers.
 */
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
