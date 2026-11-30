import { describe, expect, it } from "vitest";

import type { Building, District } from "@/lib/city/layout";
import type { StreetNetwork } from "@/lib/city/streets";
import { deriveSceneFurniture, type FurnitureItem } from "@/components/city/sceneDetails";

function network(corridors: StreetNetwork["corridors"] = []): StreetNetwork {
  return { corridors, intersections: [], blockInsets: new Map() };
}

function district(path: string, x: number, z: number, w = 12, d = 12): District {
  return { path, x, z, w, d, label: path, depth: 0 };
}

function building(fileId: string, x: number, z: number): Building {
  return { fileId, x, z, w: 2, d: 2, h: 10 };
}

function insideBuilding(x: number, z: number, item: Building): boolean {
  return x > item.x - item.w / 2 - 0.5 && x < item.x + item.w / 2 + 0.5 &&
    z > item.z - item.d / 2 - 0.5 && z < item.z + item.d / 2 + 0.5;
}

function insideTarmac(x: number, z: number, streets: StreetNetwork): boolean {
  return streets.corridors.some((corridor) => {
    const across = corridor.axis === "x" ? x - corridor.center : z - corridor.center;
    const along = corridor.axis === "x" ? z : x;
    return Math.abs(across) < corridor.width / 2 && along > corridor.from && along < corridor.to;
  });
}

describe("deriveSceneFurniture", () => {
  it("is deterministic, ID-sorted, finite, and clear of buildings and tarmac", () => {
    const streets = network([{ axis: "z", center: 0, from: -40, to: 40, width: 4 }]);
    const districts = [district("park", 10, 0), district("lawn", -10, 0)];
    const buildings = [building("park/a.ts", 10, 0)];
    const first = deriveSceneFurniture(streets, districts, buildings);
    const second = deriveSceneFurniture(streets, districts, buildings);
    expect(second).toEqual(first);
    expect(first.lamps.length + first.benches.length + first.planters.length).toBeGreaterThan(0);
    for (const [kind, items] of Object.entries(first)) {
      expect(items.map((item: FurnitureItem) => item.id)).toEqual([...items.map((item: FurnitureItem) => item.id)].sort());
      for (const item of items) {
        expect(Number.isFinite(item.x)).toBe(true);
        expect(Number.isFinite(item.z)).toBe(true);
        expect(Number.isFinite(item.rotation)).toBe(true);
        expect(Number.isFinite(item.scale)).toBe(true);
        expect(buildings.some((buildingItem) => insideBuilding(item.x, item.z, buildingItem))).toBe(false);
        if (kind !== "planters") expect(insideTarmac(item.x, item.z, streets)).toBe(false);
      }
    }
  });

  it("caps every furniture batch after deterministic sorting", () => {
    const streets = network([{ axis: "z", center: 0, from: -1000, to: 1000, width: 4 }]);
    const districts = Array.from({ length: 12 }, (_, index) => district(`garden-${index}`, index * 30, 100));
    const result = deriveSceneFurniture(streets, districts, []);
    expect(result.lamps).toHaveLength(80);
    expect(result.benches).toHaveLength(40);
    expect(result.planters).toHaveLength(60);
  });

  it("returns empty batches for empty and tiny one-building layouts", () => {
    const empty = deriveSceneFurniture(network(), [], []);
    expect(empty).toEqual({ lamps: [], benches: [], planters: [] });
    const tiny = deriveSceneFurniture(
      network([{ axis: "x", center: 0, from: 0, to: 0, width: 0 }]),
      [district("tiny", 0, 0, 1, 1)],
      [{ fileId: "tiny/a.ts", x: 0, z: 0, w: 0, d: 0, h: 0 }],
    );
    expect(tiny).toEqual({ lamps: [], benches: [], planters: [] });
  });
});
