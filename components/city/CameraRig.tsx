"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import type { Building } from "@/lib/city/layout";
import { useCityStore } from "@/lib/store";

import {
  DEFAULT_ORBIT,
  ELEVATION_MAX,
  ELEVATION_MIN,
  SPAN_MAX,
  SPAN_MIN,
  clampedOrbit,
  orbitPosition,
  orthoFrustum,
  type OrbitState,
} from "./orbitMath";

/** Orthographic zoom uses frustum span; this distance only keeps precision comfortable. */
const ORBIT_DISTANCE = 200;
const FLY_DURATION = 0.8;
const DAMPING = 8;
const ZOOM_SPEED = 0.0016;
const ORBIT_SPEED = 0.005;
const PAN_LIMIT = 240;

/** Camera + controls + store-driven tweens, remounted with each fresh city group. */
export function CameraRig({ buildings }: { buildings: Building[] }) {
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);
  const focusRequest = useCityStore((state) => state.focusRequest);
  const frameRequest = useCityStore((state) => state.frameRequest);
  const resetViewRequest = useCityStore((state) => state.resetViewRequest);

  const byId = useMemo(
    () => new Map(buildings.map((building) => [building.fileId, building])),
    [buildings],
  );

  const orbit = useRef<OrbitState>({
    target: { ...DEFAULT_ORBIT.target },
    span: DEFAULT_ORBIT.span,
    azimuth: DEFAULT_ORBIT.azimuth,
    elevation: DEFAULT_ORBIT.elevation,
  });
  const smooth = useRef<OrbitState>({
    target: { ...DEFAULT_ORBIT.target },
    span: DEFAULT_ORBIT.span,
    azimuth: DEFAULT_ORBIT.azimuth,
    elevation: DEFAULT_ORBIT.elevation,
  });
  const tween = useRef<{ t: number; from: OrbitState; to: OrbitState } | null>(null);
  const drag = useRef<{ mode: "pan" | "orbit"; lastX: number; lastY: number } | null>(null);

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

  const applyOrbit = (camera: THREE.Camera, state: OrbitState): void => {
    const ortho = camera as THREE.OrthographicCamera;
    const pos = orbitPosition(state.target, state.azimuth, state.elevation, ORBIT_DISTANCE);
    camera.position.set(pos.x, pos.y, pos.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(state.target.x, state.target.y, state.target.z);
    const frustum = orthoFrustum(state.span, size.width / size.height);
    ortho.left = frustum.left;
    ortho.right = frustum.right;
    ortho.top = frustum.top;
    ortho.bottom = frustum.bottom;
    ortho.updateProjectionMatrix();
  };

  const startTween = useCallback((to: OrbitState): void => {
    const s = smooth.current;
    tween.current = {
      t: 0,
      from: {
        target: { ...s.target },
        span: s.span,
        azimuth: s.azimuth,
        elevation: s.elevation,
      },
      to: {
        target: { ...to.target },
        span: to.span,
        azimuth: to.azimuth,
        elevation: to.elevation,
      },
    };
  }, []);

  useEffect(() => {
    if (focusRequest === null) return;
    const building = byId.get(focusRequest.fileId);
    if (building === undefined) return;
    const span = THREE.MathUtils.clamp(
      building.h * 1.5 + Math.max(building.w, building.d) * 3,
      SPAN_MIN,
      SPAN_MAX,
    );
    startTween({
      target: { x: building.x, y: Math.min(building.h * 0.55, 24), z: building.z },
      span,
      azimuth: smooth.current.azimuth,
      elevation: smooth.current.elevation,
    });
  }, [focusRequest, byId, startTween]);

  useEffect(() => {
    if (frameRequest === null) return;
    const targets = frameRequest.fileIds
      .map((id) => byId.get(id))
      .filter((building): building is Building => building !== undefined);
    if (targets.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let tallest = 0;
    for (const building of targets) {
      minX = Math.min(minX, building.x - building.w / 2);
      maxX = Math.max(maxX, building.x + building.w / 2);
      minZ = Math.min(minZ, building.z - building.d / 2);
      maxZ = Math.max(maxZ, building.z + building.d / 2);
      tallest = Math.max(tallest, building.h);
    }
    const span = THREE.MathUtils.clamp(
      Math.max(maxX - minX, maxZ - minZ) * 1.15 + tallest * 0.6 + 44,
      SPAN_MIN,
      SPAN_MAX,
    );
    startTween({
      target: { x: (minX + maxX) / 2, y: Math.min(tallest * 0.4, 16), z: (minZ + maxZ) / 2 },
      span,
      azimuth: smooth.current.azimuth,
      elevation: smooth.current.elevation,
    });
  }, [frameRequest, byId, startTween]);

  useEffect(() => {
    if (resetViewRequest === 0) return;
    startTween({
      target: { ...DEFAULT_ORBIT.target },
      span: DEFAULT_ORBIT.span,
      azimuth: DEFAULT_ORBIT.azimuth,
      elevation: DEFAULT_ORBIT.elevation,
    });
  }, [resetViewRequest, startTween]);

  useEffect(() => {
    const element = gl.domElement;
    const cancelTween = (): void => {
      tween.current = null;
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (event.button === 0 && !event.ctrlKey) {
        drag.current = { mode: "pan", lastX: event.clientX, lastY: event.clientY };
      } else if (event.button === 2 || (event.button === 0 && event.ctrlKey)) {
        drag.current = { mode: "orbit", lastX: event.clientX, lastY: event.clientY };
      }
    };
    const onPointerMove = (event: PointerEvent): void => {
      const state = drag.current;
      if (state === null) return;
      const dx = event.clientX - state.lastX;
      const dy = event.clientY - state.lastY;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      if (dx === 0 && dy === 0) return;
      cancelTween();
      const o = orbit.current;
      if (state.mode === "pan") {
        const scale = o.span / size.height;
        const sin = Math.sin(o.azimuth);
        const cos = Math.cos(o.azimuth);
        o.target.x -= (dx * cos + dy * sin) * scale;
        o.target.z += (dx * sin - dy * cos) * scale;
        o.target.y = 0;
        o.target.x = THREE.MathUtils.clamp(o.target.x, -PAN_LIMIT, PAN_LIMIT);
        o.target.z = THREE.MathUtils.clamp(o.target.z, -PAN_LIMIT, PAN_LIMIT);
      } else {
        o.azimuth -= dx * ORBIT_SPEED;
        o.elevation = THREE.MathUtils.clamp(o.elevation + dy * ORBIT_SPEED, ELEVATION_MIN, ELEVATION_MAX);
      }
    };
    const onPointerUp = (): void => {
      drag.current = null;
    };
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      cancelTween();
      const clamped = clampedOrbit(
        orbit.current.azimuth,
        orbit.current.elevation,
        orbit.current.span * (1 + event.deltaY * ZOOM_SPEED),
      );
      orbit.current.span = clamped.span;
    };
    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };
    element.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("contextmenu", onContextMenu);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("contextmenu", onContextMenu);
    };
  }, [gl, size]);

  useFrame((frame, delta) => {
    const active = tween.current;
    if (active !== null) {
      active.t = Math.min(1, active.t + delta / FLY_DURATION);
      const eased = 1 - Math.pow(1 - active.t, 3);
      const o = orbit.current;
      o.target.x = THREE.MathUtils.lerp(active.from.target.x, active.to.target.x, eased);
      o.target.y = THREE.MathUtils.lerp(active.from.target.y, active.to.target.y, eased);
      o.target.z = THREE.MathUtils.lerp(active.from.target.z, active.to.target.z, eased);
      o.span = THREE.MathUtils.lerp(active.from.span, active.to.span, eased);
      o.azimuth = THREE.MathUtils.lerp(active.from.azimuth, active.to.azimuth, eased);
      o.elevation = THREE.MathUtils.lerp(active.from.elevation, active.to.elevation, eased);
      if (active.t >= 1) tween.current = null;
    }

    const k = reducedMotion.current ? 1 : 1 - Math.exp(-DAMPING * delta);
    const s = smooth.current;
    const o = orbit.current;
    s.target.x = THREE.MathUtils.lerp(s.target.x, o.target.x, k);
    s.target.y = THREE.MathUtils.lerp(s.target.y, o.target.y, k);
    s.target.z = THREE.MathUtils.lerp(s.target.z, o.target.z, k);
    s.span = THREE.MathUtils.lerp(s.span, o.span, k);
    s.azimuth = THREE.MathUtils.lerp(s.azimuth, o.azimuth, k);
    s.elevation = THREE.MathUtils.lerp(s.elevation, o.elevation, k);
    applyOrbit(frame.camera, s);
  });

  return null;
}
