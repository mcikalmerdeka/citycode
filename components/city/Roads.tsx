"use client";

/** Neutral merged streets from deriveStreetNetwork; dependency emphasis is a separate layer. */

import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { StreetNetwork } from "@/lib/city/streets";
import { GROUND_COLORS } from "@/lib/city/theme";
import { buildRoadGeometrySet } from "./roadGeometry";

const DASH_LENGTH = 2.2;
const DASH_GAP = 2.2;

function RoadMesh({
  geometry,
  color,
  roughness = 0.85,
  offset = -1,
  receiveShadow = true,
  injectDash,
}: {
  geometry: THREE.BufferGeometry | null;
  color: string;
  roughness?: number;
  offset?: number;
  receiveShadow?: boolean;
  injectDash?: (shader: THREE.WebGLProgramParametersWithUniforms) => void;
}) {
  if (geometry === null) return null;
  return (
    <mesh geometry={geometry} receiveShadow={receiveShadow} dispose={null}>
      <meshStandardMaterial
        color={color}
        roughness={roughness}
        metalness={0}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={offset}
        polygonOffsetUnits={offset}
        onBeforeCompile={injectDash}
      />
    </mesh>
  );
}

export function Roads({ streets }: { streets: StreetNetwork }) {
  const {
    tarmacGeometry,
    pavementGeometry,
    curbGeometry,
    markingGeometry,
    crosswalkGeometry,
  } = useMemo(() => buildRoadGeometrySet(streets), [streets]);

  useEffect(
    () => () => {
      tarmacGeometry?.dispose();
      pavementGeometry?.dispose();
      curbGeometry?.dispose();
      markingGeometry?.dispose();
      crosswalkGeometry?.dispose();
    },
    [tarmacGeometry, pavementGeometry, curbGeometry, markingGeometry, crosswalkGeometry],
  );

  const injectMarkingDash = useMemo(
    () => (shader: THREE.WebGLProgramParametersWithUniforms) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vRoadUv;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvRoadUv = uv;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vRoadUv;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
           {
             float m = fract(vRoadUv.x / ${(DASH_LENGTH + DASH_GAP).toFixed(1)});
             float dash = step(${(DASH_LENGTH / (DASH_LENGTH + DASH_GAP)).toFixed(3)}, m);
             if (dash < 0.5) discard;
           }`,
        );
    },
    [],
  );

  return (
    <group>
      <RoadMesh geometry={tarmacGeometry} color={GROUND_COLORS.road} roughness={0.95} offset={-2} />
      <RoadMesh geometry={pavementGeometry} color={GROUND_COLORS.pavement} offset={-1} />
      <RoadMesh geometry={curbGeometry} color={GROUND_COLORS.curb} offset={-1} />
      <RoadMesh
        geometry={markingGeometry}
        color={GROUND_COLORS.marking}
        roughness={0.9}
        offset={-3}
        receiveShadow={false}
        injectDash={injectMarkingDash}
      />
      <RoadMesh geometry={crosswalkGeometry} color={GROUND_COLORS.crosswalk} offset={-3} />
    </group>
  );
}
