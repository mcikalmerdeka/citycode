import * as THREE from "three";

import type { StreetCorridor, StreetNetwork } from "@/lib/city/streets";

interface Point {
  x: number;
  z: number;
}

interface RibbonData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export interface RoadGeometrySet {
  tarmacGeometry: THREE.BufferGeometry | null;
  pavementGeometry: THREE.BufferGeometry | null;
  curbGeometry: THREE.BufferGeometry | null;
  markingGeometry: THREE.BufferGeometry | null;
  crosswalkGeometry: THREE.BufferGeometry | null;
}

const ROAD_Y = 0.08;
const PAVEMENT_Y = 0.075;
const CURB_Y = 0.1;
const MARKING_Y = 0.11;
export const KERB_WIDTH = 0.5;
export const PAVEMENT_WIDTH = 1.4;
const CURB_INSET = 0.15;
const ZEBRA_LENGTH = 2.2;
const ZEBRA_STRIPE = 0.55;
const ZEBRA_GAP = 0.55;
const ZEBRA_SETBACK = 0.9;
const EPSILON = 1e-6;

function emptyRibbon(): RibbonData {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

/** Append a clamped-miter flat ribbon; degenerate polylines are skipped. */
function appendRibbon(points: Point[], y: number, width: number, data: RibbonData): void {
  if (points.length < 2) return;
  const dirs: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dz = points[i + 1].z - points[i].z;
    const length = Math.hypot(dx, dz);
    if (length === 0) return;
    dirs.push({ x: dx / length, z: dz / length });
  }
  const half = width / 2;
  const base = data.positions.length / 3;
  let cumulative = 0;
  for (let j = 0; j < points.length; j++) {
    let perpX: number;
    let perpZ: number;
    if (j === 0) {
      perpX = -dirs[0].z;
      perpZ = dirs[0].x;
    } else if (j === points.length - 1) {
      const dir = dirs[dirs.length - 1];
      perpX = -dir.z;
      perpZ = dir.x;
    } else {
      const prev = dirs[j - 1];
      const next = dirs[j];
      let miterX = -prev.z + -next.z;
      let miterZ = prev.x + next.x;
      const miterLength = Math.hypot(miterX, miterZ);
      if (miterLength < 1e-6) {
        miterX = -prev.z;
        miterZ = prev.x;
      } else {
        miterX /= miterLength;
        miterZ /= miterLength;
      }
      const dot = miterX * -prev.z + miterZ * prev.x;
      const scale = Math.min(3, 1 / Math.max(0.3, Math.abs(dot)));
      perpX = miterX * scale;
      perpZ = miterZ * scale;
    }
    if (j > 0) cumulative += Math.hypot(points[j].x - points[j - 1].x, points[j].z - points[j - 1].z);
    data.positions.push(
      points[j].x + perpX * half, y, points[j].z + perpZ * half,
      points[j].x - perpX * half, y, points[j].z - perpZ * half,
    );
    data.normals.push(0, 1, 0, 0, 1, 0);
    data.uvs.push(cumulative, 0, cumulative, 1);
  }
  for (let j = 0; j < points.length - 1; j++) {
    const a = base + j * 2;
    data.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}

function buildGeometry(data: RibbonData): THREE.BufferGeometry | null {
  if (data.indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(data.uvs, 2));
  geometry.setIndex(data.indices);
  return geometry;
}

function offsetPolyline(points: Point[], offset: number): Point[] {
  if (points.length < 2) return points.map((point) => ({ ...point }));
  return points.map((point, index) => {
    const prev = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz);
    if (length === 0) return { ...point };
    return { x: point.x + (-dz / length) * offset, z: point.z + (dx / length) * offset };
  });
}

function appendQuad(data: RibbonData, minX: number, maxX: number, minZ: number, maxZ: number, y: number): void {
  const base = data.positions.length / 3;
  data.positions.push(minX, y, minZ, maxX, y, minZ, minX, y, maxZ, maxX, y, maxZ);
  data.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  data.uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
  data.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
}

function appendCrosswalks(streets: StreetNetwork, data: RibbonData): void {
  const find = (axis: "x" | "z", center: number, along: number) =>
    streets.corridors.find(
      (corridor) => corridor.axis === axis && Math.abs(corridor.center - center) < 1e-3 &&
        along >= corridor.from - 1e-3 && along <= corridor.to + 1e-3,
    );
  for (const node of streets.intersections) {
    const ns = find("x", node.x, node.z);
    const ew = find("z", node.z, node.x);
    if (ns === undefined || ew === undefined) continue;
    const pitch = ZEBRA_STRIPE + ZEBRA_GAP;
    for (const direction of [-1, 1]) {
      const start = node.z + direction * (ew.width / 2 + ZEBRA_SETBACK);
      const end = start + direction * ZEBRA_LENGTH;
      if (Math.min(start, end) < ns.from || Math.max(start, end) > ns.to) continue;
      const count = Math.floor((ns.width - ZEBRA_GAP) / pitch);
      const offset = node.x - (count * pitch - ZEBRA_GAP) / 2;
      for (let index = 0; index < count; index++) {
        const x0 = offset + index * pitch;
        appendQuad(data, x0, x0 + ZEBRA_STRIPE, Math.min(start, end), Math.max(start, end), MARKING_Y);
      }
    }
    for (const direction of [-1, 1]) {
      const start = node.x + direction * (ns.width / 2 + ZEBRA_SETBACK);
      const end = start + direction * ZEBRA_LENGTH;
      if (Math.min(start, end) < ew.from || Math.max(start, end) > ew.to) continue;
      const count = Math.floor((ew.width - ZEBRA_GAP) / pitch);
      const offset = node.z - (count * pitch - ZEBRA_GAP) / 2;
      for (let index = 0; index < count; index++) {
        const z0 = offset + index * pitch;
        appendQuad(data, Math.min(start, end), Math.max(start, end), z0, z0 + ZEBRA_STRIPE, MARKING_Y);
      }
    }
  }
}

function corridorPolyline(corridor: StreetCorridor, from = corridor.from, to = corridor.to): Point[] {
  return corridor.axis === "x"
    ? [{ x: corridor.center, z: from }, { x: corridor.center, z: to }]
    : [{ x: from, z: corridor.center }, { x: to, z: corridor.center }];
}

interface Span {
  from: number;
  to: number;
}

function crossingHalfWidth(corridor: StreetCorridor, streets: StreetNetwork, node: Point): number {
  const center = corridor.axis === "x" ? node.z : node.x;
  const along = corridor.axis === "x" ? node.x : node.z;
  const crossing = streets.corridors.find(
    (candidate) => candidate.axis !== corridor.axis && Math.abs(candidate.center - center) < EPSILON &&
      along >= candidate.from - EPSILON && along <= candidate.to + EPSILON,
  );
  return (crossing?.width ?? corridor.width) / 2;
}

function markingSpans(corridor: StreetCorridor, streets: StreetNetwork): Span[] {
  let spans: Span[] = [{ from: corridor.from, to: corridor.to }];
  for (const node of streets.intersections) {
    const onCenter = corridor.axis === "x" ? node.x : node.z;
    const along = corridor.axis === "x" ? node.z : node.x;
    if (Math.abs(onCenter - corridor.center) > EPSILON) continue;
    if (along < corridor.from || along > corridor.to) continue;
    const halfWidth = crossingHalfWidth(corridor, streets, node);
    const next: Span[] = [];
    for (const span of spans) {
      const cutFrom = Math.max(span.from, along - halfWidth);
      const cutTo = Math.min(span.to, along + halfWidth);
      if (cutFrom >= cutTo || cutTo <= span.from || cutFrom >= span.to) {
        next.push(span);
        continue;
      }
      if (cutFrom - span.from > EPSILON) next.push({ from: span.from, to: cutFrom });
      if (span.to - cutTo > EPSILON) next.push({ from: cutTo, to: span.to });
    }
    spans = next;
  }
  return spans;
}

/** Build neutral static street geometry; dependency routes live in a separate layer. */
export function buildRoadGeometrySet(streets: StreetNetwork): RoadGeometrySet {
  const tarmac = emptyRibbon();
  const pavement = emptyRibbon();
  const curb = emptyRibbon();
  const marking = emptyRibbon();
  const crosswalk = emptyRibbon();
  for (const corridor of streets.corridors) {
    const polyline = corridorPolyline(corridor);
    appendRibbon(polyline, ROAD_Y, corridor.width, tarmac);
    const curbEdge = corridor.width / 2 + CURB_INSET;
    appendRibbon(offsetPolyline(polyline, curbEdge), CURB_Y, KERB_WIDTH, curb);
    appendRibbon(offsetPolyline(polyline, -curbEdge), CURB_Y, KERB_WIDTH, curb);
    const pavementEdge = corridor.width / 2 + KERB_WIDTH + PAVEMENT_WIDTH / 2;
    appendRibbon(offsetPolyline(polyline, pavementEdge), PAVEMENT_Y, PAVEMENT_WIDTH, pavement);
    appendRibbon(offsetPolyline(polyline, -pavementEdge), PAVEMENT_Y, PAVEMENT_WIDTH, pavement);
    for (const span of markingSpans(corridor, streets)) {
      appendRibbon(corridorPolyline(corridor, span.from, span.to), MARKING_Y, 0.28, marking);
    }
  }
  appendCrosswalks(streets, crosswalk);
  return {
    tarmacGeometry: buildGeometry(tarmac),
    pavementGeometry: buildGeometry(pavement),
    curbGeometry: buildGeometry(curb),
    markingGeometry: buildGeometry(marking),
    crosswalkGeometry: buildGeometry(crosswalk),
  };
}
