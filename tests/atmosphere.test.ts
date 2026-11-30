import { describe, expect, it } from "vitest";

import { envParams } from "@/components/city/orbitMath";
import { updateWindowUniforms } from "@/components/city/buildingStyle";
import {
  backdropFor,
  lightingFor,
  rainOpacityFor,
  rainParticleCap,
  rainPointsFor,
} from "@/components/city/sceneLighting";

const HEX = /^#[0-9a-f]{6}$/;

describe("scene lighting and backdrop", () => {
  it.each(["noon", "sunset", "night"] as const)("keeps %s colors valid and intensities finite", (phase) => {
    const lighting = lightingFor(envParams(phase, "clear"));
    expect(lighting.key.color).toMatch(HEX);
    expect(lighting.hemi.sky).toMatch(HEX);
    expect(lighting.hemi.ground).toMatch(HEX);
    expect(Number.isFinite(lighting.key.intensity)).toBe(true);
    expect(Number.isFinite(lighting.hemi.intensity)).toBe(true);
    expect(Number.isFinite(lighting.ambient)).toBe(true);
    expect(lighting.key.intensity).toBeGreaterThan(0);
    expect(lighting.hemi.intensity).toBeGreaterThan(0);
    expect(lighting.ambient).toBeGreaterThanOrEqual(0);
    expect(lighting.ambient).toBeLessThanOrEqual(1);
    expect(backdropFor(envParams(phase, "clear"))).toMatch(HEX);
  });

  it("warms sunset and makes night darker with readable ambient fill", () => {
    const noon = lightingFor(envParams("noon", "clear"));
    const sunset = lightingFor(envParams("sunset", "clear"));
    const night = lightingFor(envParams("night", "clear"));
    expect(noon.key.color).toBe("#fff3e0");
    expect(sunset.key.color).not.toBe(noon.key.color);
    expect(night.key.intensity).toBeLessThan(noon.key.intensity);
    expect(night.ambient).toBeGreaterThan(noon.ambient);
    expect(backdropFor(envParams("night", "clear"))).not.toBe(backdropFor(envParams("noon", "clear")));
  });
});

describe("deterministic rain", () => {
  it("repeats by seed and keeps every point inside the supplied world bounds", () => {
    const bounds = { minX: -10, maxX: 20, minZ: -5, maxZ: 15 };
    const first = rainPointsFor(bounds, "full", 1234);
    const second = rainPointsFor(bounds, "full", 1234);
    const different = rainPointsFor(bounds, "full", 5678);
    expect(Array.from(second)).toEqual(Array.from(first));
    expect(Array.from(different)).not.toEqual(Array.from(first));
    expect(first).toHaveLength(350 * 3);
    for (let index = 0; index < first.length; index += 3) {
      expect(first[index]).toBeGreaterThanOrEqual(bounds.minX);
      expect(first[index]).toBeLessThanOrEqual(bounds.maxX);
      expect(first[index + 2]).toBeGreaterThanOrEqual(bounds.minZ);
      expect(first[index + 2]).toBeLessThanOrEqual(bounds.maxZ);
      expect(Number.isFinite(first[index + 1])).toBe(true);
    }
  });

  it("uses exact detail-tier caps and no minimal particles", () => {
    expect(rainParticleCap("full")).toBe(350);
    expect(rainParticleCap("reduced")).toBe(150);
    expect(rainParticleCap("minimal")).toBe(0);
    expect(rainPointsFor({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, "reduced", 1)).toHaveLength(450);
    expect(rainPointsFor({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, "minimal", 1)).toHaveLength(0);
  });

  it("hides reduced-motion rain without changing wet-ground input", () => {
    const env = envParams("night", "rain");
    expect(rainOpacityFor(env, "full", true)).toBe(0);
    expect(rainOpacityFor(env, "reduced", false)).toBe(1);
    expect(rainOpacityFor(env, "minimal", false)).toBe(0);
    expect(env.wet).toBe(1);
  });
});

describe("compiled wall environment uniforms", () => {
  it("updates existing window and wall-weather uniforms after compilation", () => {
    const uniforms = {
      cityNight: { value: 0 },
      cityDusk: { value: 0 },
      cityLightsOn: { value: 0 },
      cityRain: { value: 0 },
      cityCloud: { value: 0 },
      cityWet: { value: 0 },
    };
    const nightUniform = uniforms.cityNight;
    updateWindowUniforms(uniforms, envParams("night", "rain"));
    expect(uniforms.cityNight.value).toBe(1);
    expect(uniforms.cityDusk.value).toBe(0);
    expect(uniforms.cityLightsOn.value).toBe(1);
    expect(uniforms.cityRain.value).toBe(1);
    expect(uniforms.cityCloud.value).toBe(1);
    expect(uniforms.cityWet.value).toBe(1);
    expect(uniforms.cityNight).toBe(nightUniform);
  });
});
