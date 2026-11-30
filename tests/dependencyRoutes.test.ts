import { describe, expect, it } from "vitest";

import type { Building, Road } from "@/lib/city/layout";
import type { StreetNetwork } from "@/lib/city/streets";
import {
  deriveDependencyRoutes,
  selectDependencyRoads,
} from "@/components/city/dependencyRouteData";

function building(fileId: string, x: number, z = 0): Building {
  return { fileId, x, z, w: 4, d: 4, h: 8 };
}

function road(fromId: string, toId: string): Road {
  return { fromId, toId, points: [] };
}

const roads = [road("a.ts", "b.ts"), road("b.ts", "a.ts"), road("b.ts", "c.ts")];

describe("selectDependencyRoads", () => {
  it("includes incoming and outgoing selection edges once, preserving direction", () => {
    const selected = selectDependencyRoads([...roads, road("a.ts", "b.ts")], "a.ts", "selected");
    expect(selected.map((edge) => [edge.fromId, edge.toId])).toEqual([
      ["a.ts", "b.ts"],
      ["b.ts", "a.ts"],
    ]);
  });

  it("returns no selected edges without a selection or when routes are off", () => {
    expect(selectDependencyRoads(roads, null, "selected")).toEqual([]);
    expect(selectDependencyRoads(roads, "a.ts", "off")).toEqual([]);
  });

  it("returns every unique edge in all mode regardless of selection", () => {
    const all = selectDependencyRoads([...roads, road("a.ts", "b.ts")], null, "all");
    expect(all.map((edge) => [edge.fromId, edge.toId])).toEqual([
      ["a.ts", "b.ts"],
      ["b.ts", "a.ts"],
      ["b.ts", "c.ts"],
    ]);
  });
});

describe("deriveDependencyRoutes", () => {
  const emptyStreets: StreetNetwork = { corridors: [], intersections: [], blockInsets: new Map() };

  it("uses the streetless Manhattan fallback in importer-to-imported direction", () => {
    const from = { ...building("a.ts", 0), w: 4 };
    const to = { ...building("b.ts", 30), w: 6 };
    const result = deriveDependencyRoutes(emptyStreets, [road("a.ts", "b.ts")], [from, to], { selectedId: "a.ts", mode: "selected" });
    expect(result).toHaveLength(1);
    expect(result[0]?.points).toEqual([{ x: 2.5, z: 0 }, { x: 26.5, z: 0 }]);
    expect(result[0]?.fromId).toBe("a.ts");
    expect(result[0]?.toId).toBe("b.ts");
  });

  it("omits edges whose buildings are unknown", () => {
    const result = deriveDependencyRoutes(emptyStreets, [road("ghost.ts", "a.ts")], [building("a.ts", 0)], { selectedId: null, mode: "all" });
    expect(result).toEqual([]);
  });

  it("omits unserved off-street buildings without replacing the street network", () => {
    const streets: StreetNetwork = {
      corridors: [{ axis: "z", center: 0, from: -10, to: 10, width: 4 }],
      intersections: [],
      blockInsets: new Map(),
    };
    const result = deriveDependencyRoutes(
      streets,
      [road("a.ts", "b.ts")],
      [building("a.ts", 200, 200), building("b.ts", 300, 300)],
      { selectedId: "a.ts", mode: "selected" },
    );
    expect(result).toEqual([]);
    expect(streets.corridors).toHaveLength(1);
  });

  it("returns an empty route set when the selection has no edges", () => {
    const result = deriveDependencyRoutes(emptyStreets, roads, [building("a.ts", 0)], { selectedId: "missing.ts", mode: "selected" });
    expect(result).toEqual([]);
  });
});
