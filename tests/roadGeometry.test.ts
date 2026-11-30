import { describe, expect, it } from "vitest";
import * as THREE from "three";

import type { StreetNetwork } from "@/lib/city/streets";
import { buildRoadGeometrySet } from "@/components/city/roadGeometry";

function crossingNetwork(): StreetNetwork {
  return {
    corridors: [
      { axis: "x", center: 0, from: -20, to: 20, width: 4 },
      { axis: "z", center: 0, from: -20, to: 20, width: 4 },
    ],
    intersections: [{ x: 0, z: 0, axis: "x" }],
    blockInsets: new Map(),
  };
}

function geometrySignature(geometry: THREE.BufferGeometry | null) {
  if (geometry === null) return null;
  return {
    position: Array.from(geometry.getAttribute("position").array),
    normal: Array.from(geometry.getAttribute("normal").array),
    index: Array.from(geometry.getIndex()?.array ?? []),
  };
}

function signaturesOf(roadSet: ReturnType<typeof buildRoadGeometrySet>) {
  return Object.fromEntries(
    Object.entries(roadSet).map(([key, geometry]) => [key, geometrySignature(geometry)]),
  );
}

function dispose(roadSet: ReturnType<typeof buildRoadGeometrySet>): void {
  Object.values(roadSet).forEach((geometry) => geometry?.dispose());
}

describe("buildRoadGeometrySet", () => {
  it("derives deterministic neutral road, pavement, curb, marking, and crosswalk geometry", () => {
    const first = buildRoadGeometrySet(crossingNetwork());
    const second = buildRoadGeometrySet(crossingNetwork());
    try {
      expect(Object.keys(first)).toEqual([
        "tarmacGeometry",
        "pavementGeometry",
        "curbGeometry",
        "markingGeometry",
        "crosswalkGeometry",
      ]);
      expect(signaturesOf(second)).toEqual(signaturesOf(first));
      expect(first.pavementGeometry).not.toBeNull();
      expect("accentGeometry" in first).toBe(false);
      for (const geometry of Object.values(first)) {
        if (geometry === null) continue;
        for (const value of geometry.getAttribute("position").array) expect(Number.isFinite(value)).toBe(true);
        for (const value of geometry.getAttribute("normal").array) expect(Number.isFinite(value)).toBe(true);
        for (const value of geometry.getIndex()?.array ?? []) expect(Number.isFinite(value)).toBe(true);
      }
    } finally {
      dispose(first);
      dispose(second);
    }
  });

  it("splits center markings around the full intersection rectangle", () => {
    const roadSet = buildRoadGeometrySet(crossingNetwork());
    try {
      const position = roadSet.markingGeometry?.getAttribute("position");
      expect(position).toBeDefined();
      if (position === undefined) return;
      for (let index = 0; index < position.count; index++) {
        const insideX = Math.abs(position.getX(index)) < 1.99;
        const insideZ = Math.abs(position.getZ(index)) < 1.99;
        expect(insideX && insideZ).toBe(false);
      }
    } finally {
      dispose(roadSet);
    }
  });

  it("returns nullable empty geometry batches for a streetless network", () => {
    const roadSet = buildRoadGeometrySet({ corridors: [], intersections: [], blockInsets: new Map() });
    expect(Object.values(roadSet).every((geometry) => geometry === null)).toBe(true);
  });
});
