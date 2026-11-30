"use client";

/**
 * Deterministic diorama composition. Camera controls live in CameraRig;
 * layout semantics and the public { layout, changeSet } props stay unchanged.
 */

import { useMemo } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";

import type { CityLayout } from "@/lib/city/layout";
import type { ChangeSet } from "@/lib/diff/apply";
import { derivePathNetwork } from "@/lib/city/paths";
import { deriveStreetNetwork } from "@/lib/city/streets";
import { useCityStore } from "@/lib/store";

import { Buildings } from "./Buildings";
import { CameraRig } from "./CameraRig";
import { ChangeOverlays } from "./ChangeOverlays";
import { Districts } from "./Districts";
import { DependencyRoutes } from "./DependencyRoutes";
import { Roads } from "./Roads";
import { Simulation } from "./Simulation";
import { StreetFurniture } from "./StreetFurniture";
import { DioramaBase } from "./DioramaBase";
import { Environment } from "./Environment";
import { FlowOverlay } from "./FlowOverlay";
import { envParams, layoutBounds, type EnvParams } from "./orbitMath";
import { SceneEnvContext } from "./sceneEnv";

const SHADOW_EXTENT = 260;
const SHADOW_MAP_SIZE = 2048;

function lightingFor(env: EnvParams): {
  key: { color: string; intensity: number };
  hemi: { sky: string; ground: string; intensity: number };
  ambient: number;
} {
  const keyColor = new THREE.Color("#fff3e0")
    .lerp(new THREE.Color("#ffd9a0"), env.dusk * 0.8)
    .lerp(new THREE.Color("#b9c8e8"), env.night * 0.85);
  const keyIntensity =
    1.85 * (1 - env.night * 0.82) * (1 - env.cloud * 0.35) * (1 - env.rain * 0.15);
  const skyColor = new THREE.Color("#fdf6ec")
    .lerp(new THREE.Color("#cfd8e6"), env.night * 0.75)
    .lerp(new THREE.Color("#c9cdd4"), env.cloud * 0.5);
  const groundColor = new THREE.Color("#d8cbb4").lerp(new THREE.Color("#5a6472"), env.night * 0.7);
  const hemiIntensity = 0.75 * (1 - env.cloud * 0.25);
  const ambient = 0.12 + env.night * 0.5 + env.cloud * 0.08;
  return {
    key: { color: `#${keyColor.getHexString()}`, intensity: keyIntensity },
    hemi: { sky: `#${skyColor.getHexString()}`, ground: `#${groundColor.getHexString()}`, intensity: hemiIntensity },
    ambient,
  };
}

function Lighting({ env }: { env: EnvParams }) {
  const lighting = useMemo(() => lightingFor(env), [env]);
  return (
    <>
      <hemisphereLight args={[lighting.hemi.sky, lighting.hemi.ground, lighting.hemi.intensity]} />
      <ambientLight intensity={lighting.ambient} />
      <directionalLight
        position={[-60, 90, 40]}
        intensity={lighting.key.intensity}
        color={lighting.key.color}
        castShadow
        shadow-mapSize={[SHADOW_MAP_SIZE, SHADOW_MAP_SIZE]}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={20}
        shadow-camera-far={700}
        shadow-bias={-0.00035}
        shadow-normalBias={0.5}
      />
    </>
  );
}

export function CityScene({ layout, changeSet }: { layout: CityLayout; changeSet?: ChangeSet | null }) {
  const select = useCityStore((state) => state.select);
  const timeOfDay = useCityStore((state) => state.timeOfDay);
  const weather = useCityStore((state) => state.weather);
  const simEnabled = useCityStore((state) => state.simEnabled);
  const compareMap =
    changeSet === undefined || changeSet === null
      ? undefined
      : new Map(changeSet.changes.map((change) => [change.fileId, change]));
  const bounds = useMemo(() => layoutBounds(layout), [layout]);
  const env = useMemo(() => envParams(timeOfDay, weather), [timeOfDay, weather]);
  const network = useMemo(() => derivePathNetwork(layout), [layout]);
  const streets = useMemo(() => deriveStreetNetwork(layout), [layout]);

  return (
    <Canvas
      orthographic
      shadows="percentage"
      dpr={[1, 2]}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        toneMapping: THREE.NeutralToneMapping,
      }}
      camera={{ position: [0, 150, 180], near: 1, far: 3000, zoom: 1 }}
      onPointerMissed={() => select(null)}
    >
      <SceneEnvContext.Provider value={env}>
        <Lighting env={env} />
        <group key={`${layout.repoPath}:${layout.buildings.length}`}>
          <Environment bounds={bounds} />
          <DioramaBase bounds={bounds} />
          <Districts districts={layout.districts} buildings={layout.buildings} streets={streets} />
          <Roads streets={streets} />
          <DependencyRoutes streets={streets} roads={layout.roads} buildings={layout.buildings} />
          <StreetFurniture streets={streets} districts={layout.districts} buildings={layout.buildings} />
          <Buildings buildings={layout.buildings} changes={compareMap} envParams={env} />
          <Simulation
            network={network}
            repoPath={layout.repoPath}
            timeOfDay={timeOfDay}
            weather={weather}
            bounds={bounds}
            districts={layout.districts}
            buildings={layout.buildings}
            simEnabled={simEnabled}
          />
          {changeSet !== undefined && changeSet !== null ? <ChangeOverlays layout={layout} changeSet={changeSet} /> : null}
          <FlowOverlay buildings={layout.buildings} streets={streets} />
          <CameraRig buildings={layout.buildings} />
        </group>
      </SceneEnvContext.Provider>
    </Canvas>
  );
}
