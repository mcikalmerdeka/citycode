"use client";

/**
 * Deterministic diorama composition with unchanged public { layout, changeSet } props.
 * Dependency routes are Selected by default, with All/Off in World settings.
 * Atmosphere owns lighting/rain independently of Simulation; fixed detail caps
 * live in detailTier.ts. Compare switches never reposition layout geometry.
 */

import { useMemo } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";

import type { CityLayout } from "@/lib/city/layout";
import type { ChangeSet } from "@/lib/diff/apply";
import { derivePathNetwork } from "@/lib/city/paths";
import { deriveStreetNetwork } from "@/lib/city/streets";
import { useCityStore } from "@/lib/store";

import { Atmosphere } from "./Atmosphere";
import { Buildings } from "./Buildings";
import { CameraRig } from "./CameraRig";
import { ChangeOverlays } from "./ChangeOverlays";
import { Districts } from "./Districts";
import { DependencyRoutes } from "./DependencyRoutes";
import { Roads } from "./Roads";
import { Simulation } from "./Simulation";
import { StreetFurniture } from "./StreetFurniture";
import { sceneDetailTier } from "./detailTier";
import { DioramaBase } from "./DioramaBase";
import { Environment } from "./Environment";
import { FlowOverlay } from "./FlowOverlay";
import { envParams, layoutBounds } from "./orbitMath";
import { SceneEnvContext } from "./sceneEnv";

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
  const detailTier = sceneDetailTier(layout.buildings.length);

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
        <Atmosphere env={env} bounds={bounds} detailTier={detailTier} />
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
