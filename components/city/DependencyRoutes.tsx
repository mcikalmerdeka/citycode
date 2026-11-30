"use client";

/**
 * Directional dependency routes in logical importer → imported order.
 * Selected is the default; World settings also offers All and Off. One street
 * graph is reused per network, Manhattan fallback is streetless-only, and
 * reduced motion freezes dash flow without hiding the paths themselves.
 */

import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";

import type { Building, Road } from "@/lib/city/layout";
import type { StreetNetwork } from "@/lib/city/streets";
import { GROUND_COLORS } from "@/lib/city/theme";
import { useCityStore } from "@/lib/store";
import { deriveDependencyRoutes, type DependencyRoute } from "./dependencyRouteData";

const ROUTE_Y = 0.55;
const UP = new THREE.Vector3(0, 1, 0);

function usePrefersReducedMotion(): { current: boolean } {
  const ref = useRef(false);
  useEffect(() => {
    ref.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);
  return ref;
}

function arrowTransform(points: DependencyRoute["points"]) {
  const end = points[points.length - 1];
  const start = points[points.length - 2];
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  const direction = new THREE.Vector3(dx / length, 0, dz / length);
  return {
    position: [start.x + dx * 0.65, ROUTE_Y + 0.1, start.z + dz * 0.65] as [number, number, number],
    quaternion: new THREE.Quaternion().setFromUnitVectors(UP, direction),
  };
}

function DirectionalRoute({
  route,
  reducedMotion,
}: {
  route: DependencyRoute;
  reducedMotion: { current: boolean };
}) {
  const lineRef = useRef<ComponentRef<typeof Line> | null>(null);
  const points = useMemo(
    () => route.points.map((point): [number, number, number] => [point.x, ROUTE_Y, point.z]),
    [route],
  );
  const arrow = useMemo(() => arrowTransform(route.points), [route]);
  useFrame((_, delta) => {
    if (reducedMotion.current || lineRef.current === null) return;
    (lineRef.current.material as { dashOffset: number }).dashOffset -= delta * 1.8;
  });
  return (
    <group>
      <Line
        ref={lineRef}
        points={points}
        color={GROUND_COLORS.routeAccent}
        lineWidth={1.4}
        dashed
        dashSize={1.3}
        gapSize={0.9}
        transparent
        opacity={0.88}
        depthWrite={false}
      />
      {arrow === null ? null : (
        <mesh position={arrow.position} quaternion={arrow.quaternion}>
          <coneGeometry args={[0.48, 1.25, 8]} />
          <meshBasicMaterial color={GROUND_COLORS.routeAccent} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

export function DependencyRoutes({
  streets,
  roads,
  buildings,
}: {
  streets: StreetNetwork;
  roads: Road[];
  buildings: Building[];
}) {
  const selectedId = useCityStore((state) => state.selectedId);
  const mode = useCityStore((state) => state.connectionMode);
  const reducedMotion = usePrefersReducedMotion();
  const routes = useMemo(
    () => deriveDependencyRoutes(streets, roads, buildings, { selectedId, mode }),
    [streets, roads, buildings, selectedId, mode],
  );
  return (
    <group>
      {routes.map((route) => (
        <DirectionalRoute key={route.id} route={route} reducedMotion={reducedMotion} />
      ))}
    </group>
  );
}
