import type { BaseModule, Island, KitchenDesign, Room, Run, StandardsValues, WallId } from "../schema/design";
import { isTall } from "../schema/design";
import { FREESTANDING_FRIDGE_DEPTH } from "../config/standards";

export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface WallFrame {
  wall: WallId;
  length: number;
  start: Vec2;
  dir: Vec2;
  /** Normal hacia el interior de la cocina. */
  normal: Vec2;
  /** Rotación Y (rad) para que el eje +Z local de un mueble mire al interior. */
  rotY: number;
}

export const WALL_ORDER: WallId[] = ["A", "B", "C", "D"];

export const WALL_NAMES: Record<WallId, string> = {
  A: "pared A (fondo)",
  B: "pared B (derecha)",
  C: "pared C (frente)",
  D: "pared D (izquierda)",
};

/** Nombres de pared para el cliente (sin letras internas). Con artículo: «la pared del fondo». */
export const WALL_LABELS: Record<WallId, string> = {
  A: "pared del fondo",
  B: "pared de la derecha",
  C: "pared de enfrente",
  D: "pared de la izquierda",
};

export function nextWall(w: WallId): WallId {
  return WALL_ORDER[(WALL_ORDER.indexOf(w) + 1) % 4]!;
}
export function prevWall(w: WallId): WallId {
  return WALL_ORDER[(WALL_ORDER.indexOf(w) + 3) % 4]!;
}
export function oppositeWall(w: WallId): WallId {
  return WALL_ORDER[(WALL_ORDER.indexOf(w) + 2) % 4]!;
}

export function wallLength(room: Pick<Room, "length" | "width">, wall: WallId): number {
  return wall === "A" || wall === "C" ? room.length : room.width;
}

export function wallFrame(room: Pick<Room, "length" | "width">, wall: WallId): WallFrame {
  const L = room.length;
  const W = room.width;
  switch (wall) {
    case "A":
      return { wall, length: L, start: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, normal: { x: 0, z: 1 }, rotY: 0 };
    case "B":
      return { wall, length: W, start: { x: L, z: 0 }, dir: { x: 0, z: 1 }, normal: { x: -1, z: 0 }, rotY: -Math.PI / 2 };
    case "C":
      return { wall, length: L, start: { x: L, z: W }, dir: { x: -1, z: 0 }, normal: { x: 0, z: -1 }, rotY: Math.PI };
    case "D":
      return { wall, length: W, start: { x: 0, z: W }, dir: { x: 0, z: -1 }, normal: { x: 1, z: 0 }, rotY: Math.PI / 2 };
  }
}

/** Convierte (posición sobre la pared, distancia a la pared) en coordenadas de planta. */
export function toWorld(frame: WallFrame, offset: number, n: number): Vec2 {
  return {
    x: frame.start.x + frame.dir.x * offset + frame.normal.x * n,
    z: frame.start.z + frame.dir.z * offset + frame.normal.z * n,
  };
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

export function tallHeight(s: StandardsValues): number {
  return s.worktopHeight + s.upperClearance + s.upperHeight;
}

export function upperBottom(s: StandardsValues): number {
  return s.worktopHeight + s.upperClearance;
}

export function moduleDepth(m: BaseModule, s: StandardsValues, fridgeKind: "integrated" | "freestanding"): number {
  if (m.type === "tall-fridge" && fridgeKind === "freestanding") return Math.max(s.baseDepth, FREESTANDING_FRIDGE_DEPTH);
  return s.baseDepth;
}

export interface PlacedModule {
  module: BaseModule;
  index: number;
  start: number;
  end: number;
}

/** Posiciones de los módulos de un tramo sobre su pared (o sobre el eje largo de la isla). */
export function placeModules(modules: BaseModule[], origin: number): PlacedModule[] {
  let cursor = origin;
  return modules.map((module, index) => {
    const start = cursor;
    cursor += module.width;
    return { module, index, start, end: cursor };
  });
}

export function runModules(run: Run): PlacedModule[] {
  return placeModules(run.modules, run.start);
}

export function sumWidths(modules: BaseModule[]): number {
  return modules.reduce((acc, m) => acc + m.width, 0);
}

export function runDepth(run: Run, s: StandardsValues, fridgeKind: "integrated" | "freestanding"): number {
  return run.modules.reduce((d, m) => Math.max(d, moduleDepth(m, s, fridgeKind)), s.baseDepth);
}

export function hasTall(run: Run): boolean {
  return run.modules.some((m) => isTall(m.type));
}

/* ---------- Isla / península ---------- */

export function islandLongAxis(island: Pick<Island, "facing">): "x" | "z" {
  return island.facing === "A" || island.facing === "C" ? "x" : "z";
}

export function islandRect(island: Island): Rect {
  const alongX = islandLongAxis(island) === "x";
  const hx = (alongX ? island.length : island.depth) / 2;
  const hz = (alongX ? island.depth : island.length) / 2;
  return { x0: island.x - hx, x1: island.x + hx, z0: island.z - hz, z1: island.z + hz };
}

/** Rectángulo ocupado por los muebles (sin el vuelo). */
export function islandCabinetRect(island: Island): Rect {
  const r = islandRect(island);
  const cab = island.depth - island.overhang;
  switch (island.facing) {
    case "A":
      return { ...r, z1: r.z0 + cab };
    case "C":
      return { ...r, z0: r.z1 - cab };
    case "B":
      return { ...r, x0: r.x1 - cab };
    case "D":
      return { ...r, x1: r.x0 + cab };
  }
}

/** Origen (coordenada mínima del eje largo) desde el que se colocan los módulos de la isla. */
export function islandModuleOrigin(island: Island): number {
  const r = islandRect(island);
  const used = sumWidths(island.modules);
  const free = island.length - used;
  return (islandLongAxis(island) === "x" ? r.x0 : r.z0) + Math.max(0, free) / 2;
}

/** Punto central del frente de un módulo de la isla (en planta). */
export function islandModuleFront(island: Island, pm: PlacedModule): Vec2 {
  const r = islandRect(island);
  const mid = (pm.start + pm.end) / 2;
  switch (island.facing) {
    case "A":
      return { x: mid, z: r.z0 };
    case "C":
      return { x: mid, z: r.z1 };
    case "B":
      return { x: r.x1, z: mid };
    case "D":
      return { x: r.x0, z: mid };
  }
}

/** Huella de un tramo en planta (rectángulo). */
export function runRect(room: Room, run: Run, depth: number): Rect {
  const f = wallFrame(room, run.wall);
  const a = toWorld(f, run.start, 0);
  const b = toWorld(f, run.end, depth);
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
}

export function rectsOverlap(a: Rect, b: Rect, eps = 0.5): boolean {
  return a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.z0 < b.z1 - eps && b.z0 < a.z1 - eps;
}

/** Punto (en planta) del centro del frente de un módulo de tramo. */
export function runModuleFront(room: Room, run: Run, pm: PlacedModule, depth: number): Vec2 {
  return toWorld(wallFrame(room, run.wall), (pm.start + pm.end) / 2, depth);
}

/** Distancia aproximada de recorrido de tubería entre dos puntos de pared (Manhattan en planta). */
export function pipeDistance(room: Room, a: { wall: WallId; offset: number }, b: { wall: WallId; offset: number }): number {
  const pa = toWorld(wallFrame(room, a.wall), a.offset, 0);
  const pb = toWorld(wallFrame(room, b.wall), b.offset, 0);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.z - pb.z);
}

export function designModules(design: KitchenDesign) {
  const out: { where: "run" | "island"; run?: Run; pm: PlacedModule }[] = [];
  for (const run of design.runs) for (const pm of runModules(run)) out.push({ where: "run", run, pm });
  if (design.island) {
    for (const pm of placeModules(design.island.modules, islandModuleOrigin(design.island))) out.push({ where: "island", pm });
  }
  return out;
}

export function roundCm(n: number): number {
  return Math.round(n * 10) / 10;
}
