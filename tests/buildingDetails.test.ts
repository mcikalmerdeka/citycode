import { describe, expect, it } from "vitest";

import type { Building } from "@/lib/city/layout";
import {
  buildVariantGeometries,
  deriveArchitecturalDetails,
} from "@/components/city/buildingStyle";

function building(fileId: string, overrides: Partial<Building> = {}): Building {
  return {
    fileId,
    x: 12,
    z: -8,
    w: 8,
    d: 6,
    h: 18,
    ...overrides,
  };
}

function positionsOf(geometry: ReturnType<typeof buildVariantGeometries>[number]) {
  return Array.from({ length: geometry.getAttribute("position").count }, (_, index) => ({
    x: geometry.getAttribute("position").getX(index),
    y: geometry.getAttribute("position").getY(index),
    z: geometry.getAttribute("position").getZ(index),
  }));
}

describe("normalized architectural wall geometry", () => {
  it("keeps every variant base-anchored, unit-high, and within its instance footprint", () => {
    const geometries = buildVariantGeometries();
    try {
      for (const geometry of geometries) {
        geometry.computeBoundingBox();
        expect(geometry.boundingBox?.min.y).toBeCloseTo(0);
        expect(geometry.boundingBox?.max.y).toBeCloseTo(1);
        for (const point of positionsOf(geometry)) {
          expect(Number.isFinite(point.x)).toBe(true);
          expect(Number.isFinite(point.y)).toBe(true);
          expect(Number.isFinite(point.z)).toBe(true);
          expect(Math.abs(point.x)).toBeLessThanOrEqual(0.53);
          expect(Math.abs(point.z)).toBeLessThanOrEqual(0.53);
        }
      }
    } finally {
      geometries.forEach((geometry) => geometry.dispose());
    }
  });

  it("gives the tower a setback upper volume instead of a single box", () => {
    const geometries = buildVariantGeometries();
    try {
      const points = positionsOf(geometries[2]);
      const upper = points.filter((point) => point.y > 0.999);
      const step = points.filter((point) => point.y > 0.55 && point.y < 0.85);
      expect(upper.length).toBeGreaterThan(0);
      expect(Math.max(...upper.map((point) => Math.abs(point.x)))).toBeLessThan(0.45);
      expect(Math.max(...upper.map((point) => Math.abs(point.z)))).toBeLessThan(0.45);
      expect(Math.max(...step.map((point) => Math.abs(point.x)))).toBeGreaterThan(0.49);
    } finally {
      geometries.forEach((geometry) => geometry.dispose());
    }
  });

  it("gives the townhouse a restrained plinth inside the normalized bounds", () => {
    const geometries = buildVariantGeometries();
    try {
      const base = positionsOf(geometries[1]).filter((point) => Math.abs(point.y) < 1e-6);
      expect(Math.max(...base.map((point) => Math.abs(point.x)))).toBeGreaterThan(0.5);
      expect(Math.max(...base.map((point) => Math.abs(point.x)))).toBeLessThanOrEqual(0.53);
    } finally {
      geometries.forEach((geometry) => geometry.dispose());
    }
  });
});

describe("deriveArchitecturalDetails", () => {
  it("derives repeatable façade and rooftop batches in building order", () => {
    const buildings = [
      building("src/tower.ts"),
      building("src/shop.ts", { h: 7 }),
      building("src/house.ts", { h: 4, w: 7, d: 5 }),
    ];
    const first = deriveArchitecturalDetails(buildings, new Set());
    const second = deriveArchitecturalDetails(buildings, new Set());
    expect(second).toEqual(first);
    expect(first.entrances).toHaveLength(buildings.length);
    expect(first.cornices.length).toBeGreaterThan(0);
    expect(first.entrances[0]?.x).toBe(buildings[0]?.x);
    for (const box of Object.values(first).flat()) {
      for (const value of [box.x, box.y, box.z, box.w, box.h, box.d]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(box.w).toBeGreaterThan(0);
      expect(box.h).toBeGreaterThan(0);
      expect(box.d).toBeGreaterThan(0);
    }
  });

  it("omits all optional detail from foundations", () => {
    const foundation = building("src/foundation.ts");
    const details = deriveArchitecturalDetails([foundation], new Set([foundation.fileId]));
    expect(Object.values(details).every((batch) => batch.length === 0)).toBe(true);
  });

  it("skips optional detail rather than emitting invalid boxes for zero-sized buildings", () => {
    const tiny = building("src/tiny.ts", { w: 0, d: 0, h: 0 });
    const details = deriveArchitecturalDetails([tiny], new Set());
    expect(Object.values(details).every((batch) => batch.length === 0)).toBe(true);
  });
});
