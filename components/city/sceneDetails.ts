import type { Building, District } from "@/lib/city/layout";
import type { StreetCorridor, StreetNetwork } from "@/lib/city/streets";
import { TREE_COLORS } from "@/lib/city/theme";
import { KERB_WIDTH, PAVEMENT_WIDTH } from "./roadGeometry";

export interface FurnitureItem {
  id: string;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  colorIndex: number;
}

export interface SceneFurniture {
  lamps: FurnitureItem[];
  benches: FurnitureItem[];
  planters: FurnitureItem[];
}

export const SCENE_FURNITURE_CAPS = { lamps: 80, benches: 40, planters: 60 } as const;

const LAMP_SPACING = 12;
const BENCH_SPACING = 18;
const BUILDING_CLEARANCE = 0.5;
const PLANTER_EDGE_CLEARANCE = 1;

type StreetFurnitureKind = "lamps" | "benches";

function hashOf(value: string): number {
  let hash = 7;
  for (let index = 0; index < value.length; index++) hash = (hash * 31 + value.charCodeAt(index)) | 0;
  return hash >>> 0;
}

function byId(a: FurnitureItem, b: FurnitureItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function insideRect(x: number, z: number, cx: number, cz: number, halfW: number, halfD: number, setback = 0): boolean {
  return x > cx - halfW - setback && x < cx + halfW + setback &&
    z > cz - halfD - setback && z < cz + halfD + setback;
}

function hitsBuilding(x: number, z: number, buildings: readonly Building[]): boolean {
  return buildings.some((building) =>
    insideRect(x, z, building.x, building.z, building.w / 2, building.d / 2, BUILDING_CLEARANCE),
  );
}

function hitsDistrict(x: number, z: number, districts: readonly District[]): boolean {
  return districts.some((district) => insideRect(x, z, district.x, district.z, district.w / 2, district.d / 2));
}

function hitsTarmac(x: number, z: number, streets: StreetNetwork): boolean {
  return streets.corridors.some((corridor) => {
    const across = corridor.axis === "x" ? x - corridor.center : z - corridor.center;
    const along = corridor.axis === "x" ? z : x;
    return Math.abs(across) < corridor.width / 2 && along > corridor.from && along < corridor.to;
  });
}

function corridorKey(corridor: StreetCorridor): string {
  return `${corridor.axis}:${corridor.center}:${corridor.from}:${corridor.to}:${corridor.width}`;
}

function streetCandidates(
  streets: StreetNetwork,
  districts: readonly District[],
  buildings: readonly Building[],
  kind: StreetFurnitureKind,
): FurnitureItem[] {
  const items: FurnitureItem[] = [];
  const spacing = kind === "lamps" ? LAMP_SPACING : BENCH_SPACING;
  for (const corridor of streets.corridors) {
    const length = corridor.to - corridor.from;
    if (!Number.isFinite(length) || length <= 0 || corridor.width <= 0) continue;
    const count = Math.max(1, Math.floor(length / spacing));
    const offset = corridor.width / 2 + KERB_WIDTH + PAVEMENT_WIDTH / 2;
    for (let index = 0; index < count; index++) {
      const along = corridor.from + ((index + 0.5) * length) / count;
      for (const side of [-1, 1]) {
        const x = corridor.axis === "x" ? corridor.center + side * offset : along;
        const z = corridor.axis === "x" ? along : corridor.center + side * offset;
        if (hitsBuilding(x, z, buildings) || hitsDistrict(x, z, districts) || hitsTarmac(x, z, streets)) continue;
        const key = `${kind}:${corridorKey(corridor)}:${along.toFixed(3)}:${side}`;
        const hash = hashOf(key);
        items.push({
          id: key,
          x,
          z,
          rotation: corridor.axis === "x" ? side * Math.PI / 2 : side > 0 ? Math.PI : 0,
          scale: 0.9 + (hash % 5) * 0.05,
          colorIndex: (hash >>> 4) % 4,
        });
      }
    }
  }
  return items.sort(byId).slice(0, SCENE_FURNITURE_CAPS[kind]);
}

/** Plaza rule shared with Districts: at least half the busiest district's LOC proxy. */
export function isPlazaDistrict(district: District, totalHeight: Map<string, number>): boolean {
  const own = totalHeight.get(district.path) ?? 0;
  let max = 0;
  for (const value of totalHeight.values()) max = Math.max(max, value);
  return own >= max / 2 && own > 0;
}

function districtHeights(districts: readonly District[], buildings: readonly Building[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const building of buildings) {
    for (const district of districts) {
      if (!building.fileId.startsWith(`${district.path}/`)) continue;
      totals.set(district.path, (totals.get(district.path) ?? 0) + building.h);
    }
  }
  return totals;
}

interface Patch {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

function districtPatch(district: District, streets: StreetNetwork): Patch | null {
  const inset = streets.blockInsets.get(district.path) ?? { x: 0, z: 0, top: 0, bottom: 0 };
  const curbWidth = Math.min(0.6 + district.depth * 0.1, district.w / 4, district.d / 4);
  const blockW = Math.max(1, district.w - 2 * inset.x);
  const blockD = Math.max(1, district.d - inset.top - inset.bottom);
  const halfW = Math.max(0.5, blockW - 2 * curbWidth) / 2 - PLANTER_EDGE_CLEARANCE;
  const halfD = Math.max(0.5, blockD - 2 * curbWidth) / 2 - PLANTER_EDGE_CLEARANCE;
  if (halfW <= 0 || halfD <= 0) return null;
  return { x: district.x, z: district.z + (inset.bottom - inset.top) / 2, halfW, halfD };
}

function planterCandidates(
  streets: StreetNetwork,
  districts: readonly District[],
  buildings: readonly Building[],
): FurnitureItem[] {
  const items: FurnitureItem[] = [];
  const totals = districtHeights(districts, buildings);
  for (const district of districts) {
    const patch = districtPatch(district, streets);
    if (patch === null) continue;
    const plaza = isPlazaDistrict(district, totals);
    for (let ix = 0; ix < 3; ix++) {
      for (let iz = 0; iz < 3; iz++) {
        if (plaza && ix === 1 && iz === 1) continue;
        const x = patch.x + (ix - 1) * patch.halfW * 0.72;
        const z = patch.z + (iz - 1) * patch.halfD * 0.72;
        if (hitsBuilding(x, z, buildings) || hitsTarmac(x, z, streets)) continue;
        const id = `planter:${district.path}:${ix}:${iz}`;
        const hash = hashOf(id);
        items.push({
          id, x, z,
          rotation: (hash % 8) * Math.PI / 4,
          scale: 0.85 + (hash % 6) * 0.06,
          colorIndex: (hash >>> 8) % TREE_COLORS.autumnTones.length,
        });
      }
    }
  }
  return items.sort(byId).slice(0, SCENE_FURNITURE_CAPS.planters);
}

/** Deterministic, bounded street furniture and district planting. */
export function deriveSceneFurniture(
  streets: StreetNetwork,
  districts: readonly District[],
  buildings: readonly Building[],
): SceneFurniture {
  return {
    lamps: streetCandidates(streets, districts, buildings, "lamps"),
    benches: streetCandidates(streets, districts, buildings, "benches"),
    planters: planterCandidates(streets, districts, buildings),
  };
}
