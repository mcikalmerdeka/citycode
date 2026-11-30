import type { Building, Road } from "@/lib/city/layout";
import { routeRoad } from "@/lib/city/layout";
import { buildStreetGraph } from "@/lib/city/streetGraph";
import { routeAlongStreets, type StreetNetwork } from "@/lib/city/streets";
import type { ConnectionMode } from "@/lib/store";

export interface DependencyRoute {
  id: string;
  fromId: string;
  toId: string;
  points: Array<{ x: number; z: number }>;
}

export interface DependencySelection {
  selectedId: string | null;
  mode: ConnectionMode;
}

/** Stable edge filtering; reverse edges remain distinct directional routes. */
export function selectDependencyRoads(
  roads: readonly Road[],
  selectedId: string | null,
  mode: ConnectionMode,
): Road[] {
  if (mode === "off" || (mode === "selected" && selectedId === null)) return [];
  const seen = new Set<string>();
  const selected: Road[] = [];
  for (const road of roads) {
    if (mode === "selected" && road.fromId !== selectedId && road.toId !== selectedId) continue;
    const key = `${road.fromId}\0${road.toId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push(road);
  }
  return selected;
}

/** Route selected edges along streets, with Manhattan geometry only when no streets exist. */
export function deriveDependencyRoutes(
  streets: StreetNetwork,
  roads: readonly Road[],
  buildings: readonly Building[],
  selection: DependencySelection,
): DependencyRoute[] {
  const edges = selectDependencyRoads(roads, selection.selectedId, selection.mode);
  if (edges.length === 0) return [];
  const byId = new Map(buildings.map((building) => [building.fileId, building]));
  const graph = buildStreetGraph(streets);
  const routes: DependencyRoute[] = [];
  for (const edge of edges) {
    const from = byId.get(edge.fromId);
    const to = byId.get(edge.toId);
    if (from === undefined || to === undefined) continue;
    const points = streets.corridors.length === 0
      ? routeRoad(from, to)
      : routeAlongStreets(streets, from, to, graph);
    if (points.length < 2) continue;
    routes.push({ id: `${edge.fromId}\0${edge.toId}`, fromId: edge.fromId, toId: edge.toId, points });
  }
  return routes;
}
