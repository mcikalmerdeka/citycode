import * as THREE from "three";

import { GROUND_COLORS } from "@/lib/city/theme";
import type { SceneDetailTier } from "./detailTier";
import type { EnvParams, LayoutBounds } from "./orbitMath";

export interface SceneLighting {
  key: { color: string; intensity: number };
  hemi: { sky: string; ground: string; intensity: number };
  ambient: number;
}

/** Existing warm key, hemisphere fill, and ambient response to normalized environment values. */
export function lightingFor(env: EnvParams): SceneLighting {
  const keyColor = new THREE.Color("#fff3e0")
    .lerp(new THREE.Color("#ffd9a0"), env.dusk * 0.8)
    .lerp(new THREE.Color("#b9c8e8"), env.night * 0.85);
  const keyIntensity = 1.85 * (1 - env.night * 0.82) * (1 - env.cloud * 0.35) * (1 - env.rain * 0.15);
  const skyColor = new THREE.Color("#fdf6ec")
    .lerp(new THREE.Color("#cfd8e6"), env.night * 0.75)
    .lerp(new THREE.Color("#c9cdd4"), env.cloud * 0.5);
  const groundColor = new THREE.Color("#d8cbb4").lerp(new THREE.Color("#5a6472"), env.night * 0.7);
  return {
    key: { color: `#${keyColor.getHexString()}`, intensity: keyIntensity },
    hemi: {
      sky: `#${skyColor.getHexString()}`,
      ground: `#${groundColor.getHexString()}`,
      intensity: 0.75 * (1 - env.cloud * 0.25),
    },
    ambient: 0.12 + env.night * 0.5 + env.cloud * 0.08,
  };
}

/** Coordinated Canvas backdrop; DOM panel colors and text contrast remain independent. */
export function backdropFor(env: EnvParams): string {
  const color = new THREE.Color(GROUND_COLORS.backdrop)
    .lerp(new THREE.Color("#ead7c2"), env.dusk * 0.55)
    .lerp(new THREE.Color("#182238"), env.night * 0.88)
    .lerp(new THREE.Color("#c9cdd4"), env.cloud * 0.45);
  return `#${color.getHexString()}`;
}

export function rainParticleCap(tier: SceneDetailTier): number {
  if (tier === "full") return 350;
  return tier === "reduced" ? 150 : 0;
}

/** Fixed-seed rain origins, bounded in X/Z and vertically above the diorama. */
export function rainPointsFor(bounds: LayoutBounds, tier: SceneDetailTier, seed = 7331): Float32Array {
  const count = rainParticleCap(tier);
  const points = new Float32Array(count * 3);
  let state = seed >>> 0;
  const random = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let index = 0; index < count; index++) {
    points[index * 3] = THREE.MathUtils.lerp(bounds.minX, bounds.maxX, random());
    points[index * 3 + 1] = 8 + random() * 36;
    points[index * 3 + 2] = THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, random());
  }
  return points;
}

/** Reduced motion hides decorative rain while the unchanged env.wet continues to drive wet ground. */
export function rainOpacityFor(env: EnvParams, tier: SceneDetailTier, reducedMotion: boolean): number {
  return reducedMotion || rainParticleCap(tier) === 0 ? 0 : env.rain;
}
