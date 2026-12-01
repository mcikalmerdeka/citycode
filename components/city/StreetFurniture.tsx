"use client";

/** Instanced lamps, benches, and planters; all decorative furniture is full-tier only. */

import { useContext, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { Building, District } from "@/lib/city/layout";
import type { StreetNetwork } from "@/lib/city/streets";
import { STREET_FURNITURE_COLORS, TREE_COLORS } from "@/lib/city/theme";
import { sceneDetailTier } from "./detailTier";
import { deriveSceneFurniture, type FurnitureItem } from "./sceneDetails";
import { SceneEnvContext } from "./sceneEnv";

interface PartSpec {
  geometry: THREE.BufferGeometry;
  dimensions: [number, number, number];
  baseY: number;
  offset?: [number, number, number];
  colors: readonly string[];
  roughness: number;
  emissive?: string;
  emissiveIntensity?: number;
}

const tmpMatrix = new THREE.Matrix4();
const tmpPosition = new THREE.Vector3();
const tmpQuaternion = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpEuler = new THREE.Euler();
const tmpColor = new THREE.Color();

function FurniturePart({ items, spec }: { items: FurnitureItem[]; spec: PartSpec }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const offset = spec.offset ?? [0, 0, 0];
    items.forEach((item, index) => {
      const localX = offset[0] * item.scale;
      const localZ = offset[2] * item.scale;
      const cos = Math.cos(item.rotation);
      const sin = Math.sin(item.rotation);
      tmpMatrix.compose(
        tmpPosition.set(
          item.x + localX * cos + localZ * sin,
          spec.baseY + offset[1] * item.scale,
          item.z - localX * sin + localZ * cos,
        ),
        tmpQuaternion.setFromEuler(tmpEuler.set(0, item.rotation, 0)),
        tmpScale.set(
          spec.dimensions[0] * item.scale,
          spec.dimensions[1] * item.scale,
          spec.dimensions[2] * item.scale,
        ),
      );
      mesh.setMatrixAt(index, tmpMatrix);
      mesh.setColorAt(index, tmpColor.set(spec.colors[item.colorIndex % spec.colors.length]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
  }, [items, spec]);
  if (items.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[spec.geometry, undefined, items.length]}
      castShadow
      receiveShadow
      dispose={null}
    >
      <meshStandardMaterial
        roughness={spec.roughness}
        metalness={0.05}
        emissive={spec.emissive}
        emissiveIntensity={spec.emissiveIntensity ?? 0}
      />
    </instancedMesh>
  );
}

export function StreetFurniture({
  streets,
  districts,
  buildings,
}: {
  streets: StreetNetwork;
  districts: District[];
  buildings: Building[];
}) {
  const env = useContext(SceneEnvContext);
  const items = useMemo(
    () => deriveSceneFurniture(streets, districts, buildings),
    [streets, districts, buildings],
  );
  const geometries = useMemo(() => ({
    box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    pole: new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0),
    foliage: new THREE.CylinderGeometry(0.65, 1, 1, 7).translate(0, 0.5, 0),
  }), []);
  useEffect(
    () => () => Object.values(geometries).forEach((geometry) => geometry.dispose()),
    [geometries],
  );

  const specs = useMemo<Record<string, PartSpec>>(() => ({
    lampPole: {
      geometry: geometries.pole, dimensions: [0.08, 3.4, 0.08], baseY: 0.12,
      colors: [STREET_FURNITURE_COLORS.metal], roughness: 0.72,
    },
    lampHead: {
      geometry: geometries.box, dimensions: [0.42, 0.38, 0.42], baseY: 3.45,
      colors: [STREET_FURNITURE_COLORS.glass], roughness: 0.35,
      emissive: STREET_FURNITURE_COLORS.glass,
      emissiveIntensity: 0.2 + Math.max(env.night, env.lightsOn) * 1.1,
    },
    benchSeat: {
      geometry: geometries.box, dimensions: [1.5, 0.16, 0.55], baseY: 0.42,
      colors: [STREET_FURNITURE_COLORS.benchWood], roughness: 0.86,
    },
    benchBack: {
      geometry: geometries.box, dimensions: [1.5, 0.65, 0.14], baseY: 0.5,
      offset: [0, 0, 0.28], colors: [STREET_FURNITURE_COLORS.benchWood], roughness: 0.86,
    },
    planterTub: {
      geometry: geometries.box, dimensions: [0.85, 0.5, 0.85], baseY: 0.08,
      colors: [STREET_FURNITURE_COLORS.planterTub], roughness: 0.92,
    },
    planterFoliage: {
      geometry: geometries.foliage, dimensions: [0.75, 0.85, 0.75], baseY: 0.55,
      colors: TREE_COLORS.autumnTones, roughness: 0.9,
    },
  }), [geometries, env.night, env.lightsOn]);

  if (sceneDetailTier(buildings.length) !== "full") return null;
  return (
    <group>
      <FurniturePart items={items.lamps} spec={specs.lampPole} />
      <FurniturePart items={items.lamps} spec={specs.lampHead} />
      <FurniturePart items={items.benches} spec={specs.benchSeat} />
      <FurniturePart items={items.benches} spec={specs.benchBack} />
      <FurniturePart items={items.planters} spec={specs.planterTub} />
      <FurniturePart items={items.planters} spec={specs.planterFoliage} />
    </group>
  );
}
