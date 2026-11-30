"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Html, Outlines } from "@react-three/drei";

import type { Building } from "@/lib/city/layout";

const SELECTION_SCALE = 1.02;
const SELECTION_COLOR = "#e4a33c";
const LABEL_STYLE = {
  pointerEvents: "none",
  userSelect: "none",
  whiteSpace: "nowrap",
  border: "1px solid rgba(88, 67, 42, 0.22)",
  borderRadius: "6px",
  background: "rgba(251, 250, 247, 0.94)",
  color: "#3e3a36",
  boxShadow: "0 2px 8px rgba(62, 58, 54, 0.14)",
  padding: "4px 7px",
  fontSize: "11px",
  lineHeight: 1.2,
  fontFamily: "var(--font-geist-sans), sans-serif",
} as const;

function FileLabel({ building }: { building: Building }) {
  const basename = building.fileId.split("/").pop() ?? building.fileId;
  return (
    <Html
      position={[building.x, Math.max(0.5, building.h) + 1.2, building.z]}
      center
      style={LABEL_STYLE}
      zIndexRange={[20, 0]}
    >
      {basename}
    </Html>
  );
}

/** Hover labels are visual only: they never select or intercept camera drag. */
export function HoverLabel({ building, detailed }: { building: Building; detailed: boolean }) {
  return detailed ? <FileLabel building={building} /> : null;
}

/** Non-occluding selection volume, outline, and base ring. */
export function SelectionIndicator({
  building,
  hovered,
  detailed,
}: {
  building: Building;
  hovered: boolean;
  detailed: boolean;
}) {
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.current = query.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      reducedMotion.current = event.matches;
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useFrame(({ clock }) => {
    if (material.current === null) return;
    const wave = reducedMotion.current ? 0 : Math.sin(clock.elapsedTime * 2.4);
    material.current.opacity = 0.12 + wave * 0.025;
  });

  const height = Math.max(0.05, building.h) * SELECTION_SCALE;
  const radius = Math.max(building.w, building.d, 0.05);
  return (
    <group>
      <mesh
        position={[building.x, height / 2, building.z]}
        scale={[Math.max(0.05, building.w) * SELECTION_SCALE, height, Math.max(0.05, building.d) * SELECTION_SCALE]}
      >
        <boxGeometry />
        <meshBasicMaterial
          ref={material}
          color={SELECTION_COLOR}
          transparent
          opacity={0.12}
          depthWrite={false}
        />
        <Outlines thickness={0.04} color={SELECTION_COLOR} opacity={0.9} transparent />
      </mesh>
      <mesh position={[building.x, 0.14, building.z]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[radius * 0.62, radius * 0.72, 40]} />
        <meshBasicMaterial
          color={SELECTION_COLOR}
          transparent
          opacity={0.72}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {detailed && hovered ? <FileLabel building={building} /> : null}
    </group>
  );
}
