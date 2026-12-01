"use client";

/** Independent atmosphere clock: lighting, backdrop, and rain continue with simulation off. */

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import type { SceneDetailTier } from "./detailTier";
import type { EnvParams, LayoutBounds } from "./orbitMath";
import { NEUTRAL_ENV } from "./sceneEnv";
import {
  backdropFor,
  lightingFor,
  rainOpacityFor,
  rainParticleCap,
  rainPointsFor,
} from "./sceneLighting";

const SHADOW_EXTENT = 260;
const SHADOW_MAP_SIZE = 2048;
const ATMOSPHERE_DAMPING = 4;
const INITIAL_LIGHTING = lightingFor(NEUTRAL_ENV);

const RAIN_VERTEX = `
  uniform float uTime;
  uniform float uRain;
  uniform float uWind;
  varying float vRain;
  void main() {
    vec3 p = position;
    float seed = fract(sin(position.x * 12.9898 + position.z * 78.233) * 43758.5453);
    float speed = 7.0 + seed * 5.0;
    p.y = 6.0 + mod(position.y - 6.0 - uTime * speed, 38.0);
    p.x += uWind * (44.0 - p.y) * 0.06;
    vRain = uRain;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = 4.0 + 2.0 * uRain;
  }
`;

const RAIN_FRAGMENT = `
  varying float vRain;
  void main() {
    if (vRain < 0.01) discard;
    float streak = 1.0 - smoothstep(0.12, 0.28, abs(gl_PointCoord.x - 0.5));
    float fade = smoothstep(0.0, 0.2, gl_PointCoord.y) * (1.0 - smoothstep(0.8, 1.0, gl_PointCoord.y));
    float alpha = streak * fade * vRain * 0.65;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(0.75, 0.82, 0.9, alpha);
  }
`;

function useReducedMotion(): { current: boolean } {
  const ref = useRef(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    ref.current = query.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      ref.current = event.matches;
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return ref;
}

function Rain({
  env,
  bounds,
  detailTier,
  reducedMotion,
}: {
  env: EnvParams;
  bounds: LayoutBounds;
  detailTier: SceneDetailTier;
  reducedMotion: { current: boolean };
}) {
  const points = useRef<THREE.Points>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const time = useRef(0);
  const smooth = useRef<EnvParams>({ ...env });
  const geometry = useMemo(() => {
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(rainPointsFor(bounds, detailTier), 3));
    return result;
  }, [bounds, detailTier]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uRain: { value: 0 },
    uWind: { value: 0 },
  }), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => {
    const shader = material.current;
    return () => shader?.dispose();
  }, []);

  useFrame((_, delta) => {
    const k = reducedMotion.current ? 1 : 1 - Math.exp(-ATMOSPHERE_DAMPING * delta);
    for (const key of Object.keys(smooth.current) as (keyof EnvParams)[]) {
      smooth.current[key] = THREE.MathUtils.lerp(smooth.current[key], env[key], k);
    }
    if (!reducedMotion.current) time.current += delta;
    const shader = material.current;
    if (shader === null) return;
    shader.uniforms.uTime.value = time.current;
    shader.uniforms.uRain.value = rainOpacityFor(smooth.current, detailTier, reducedMotion.current);
    shader.uniforms.uWind.value = smooth.current.wind;
    if (points.current !== null) {
      points.current.visible = shader.uniforms.uRain.value > 0.005;
    }
  });

  return (
    <points ref={points} geometry={geometry} visible={rainParticleCap(detailTier) > 0} dispose={null}>
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={RAIN_VERTEX}
        fragmentShader={RAIN_FRAGMENT}
        transparent
        depthWrite={false}
      />
    </points>
  );
}

export function Atmosphere({ env, bounds, detailTier }: {
  env: EnvParams;
  bounds: LayoutBounds;
  detailTier: SceneDetailTier;
}) {
  const gl = useThree((state) => state.gl);
  const reducedMotion = useReducedMotion();
  const lighting = useMemo(() => lightingFor(env), [env]);
  const colors = useMemo(() => ({
    key: new THREE.Color(lighting.key.color),
    sky: new THREE.Color(lighting.hemi.sky),
    ground: new THREE.Color(lighting.hemi.ground),
    backdrop: new THREE.Color(backdropFor(env)),
  }), [lighting, env]);
  const keyLight = useRef<THREE.DirectionalLight>(null);
  const hemisphere = useRef<THREE.HemisphereLight>(null);
  const ambient = useRef<THREE.AmbientLight>(null);
  const backdrop = useRef(new THREE.Color(backdropFor(env)));
  const backdropCss = useRef("");

  useEffect(() => {
    const element = gl.domElement;
    return () => {
      element.style.backgroundColor = "";
    };
  }, [gl]);

  useFrame((frame, delta) => {
    const k = reducedMotion.current ? 1 : 1 - Math.exp(-ATMOSPHERE_DAMPING * delta);
    if (keyLight.current !== null) {
      keyLight.current.color.lerp(colors.key, k);
      keyLight.current.intensity = THREE.MathUtils.lerp(keyLight.current.intensity, lighting.key.intensity, k);
    }
    if (hemisphere.current !== null) {
      hemisphere.current.color.lerp(colors.sky, k);
      hemisphere.current.groundColor.lerp(colors.ground, k);
      hemisphere.current.intensity = THREE.MathUtils.lerp(hemisphere.current.intensity, lighting.hemi.intensity, k);
    }
    if (ambient.current !== null) {
      ambient.current.intensity = THREE.MathUtils.lerp(ambient.current.intensity, lighting.ambient, k);
    }
    backdrop.current.lerp(colors.backdrop, k);
    const css = `#${backdrop.current.getHexString()}`;
    if (css !== backdropCss.current) {
      frame.gl.domElement.style.backgroundColor = css;
      backdropCss.current = css;
    }
  });

  return (
    <>
      <hemisphereLight
        ref={hemisphere}
        args={[INITIAL_LIGHTING.hemi.sky, INITIAL_LIGHTING.hemi.ground, INITIAL_LIGHTING.hemi.intensity]}
      />
      <ambientLight ref={ambient} intensity={INITIAL_LIGHTING.ambient} />
      <directionalLight
        ref={keyLight}
        position={[-60, 90, 40]}
        intensity={INITIAL_LIGHTING.key.intensity}
        color={INITIAL_LIGHTING.key.color}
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
      <Rain env={env} bounds={bounds} detailTier={detailTier} reducedMotion={reducedMotion} />
    </>
  );
}
