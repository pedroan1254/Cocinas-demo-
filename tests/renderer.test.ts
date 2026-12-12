import { describe, expect, it } from "vitest";
import { buildSceneSpec, type ModuleSpec, type Part, type SceneSpec } from "../renderer/layout";
import { islaRequest, lRequest, linealRequest } from "./fixtures/requests";
import { designFor } from "./helpers";

const kitchens = [
  ["lineal", linealRequest],
  ["en L", lRequest],
  ["con isla", islaRequest],
] as const;

/** Convierte un punto local (cm) de un marco a planta. */
function toPlan(m: ModuleSpec, x: number, z: number) {
  const c = Math.cos(m.frame.rotY);
  const s = Math.sin(m.frame.rotY);
  return { x: m.frame.origin.x + x * c + z * s, z: m.frame.origin.z - x * s + z * c };
}

function allParts(spec: SceneSpec): { module: ModuleSpec; part: Part }[] {
  return spec.modules.flatMap((module) => [
    ...module.parts.map((part) => ({ module, part })),
    ...module.openables.flatMap((o) => o.parts.map((part) => ({ module, part }))),
  ]);
}

describe("renderer: de JSON a escena (sin Three.js)", () => {
  it.each(kitchens)("%s: genera una pieza por módulo y mueble alto", (_n, req) => {
    const d = designFor(req);
    const spec = buildSceneSpec(d);
    const ids = new Set(spec.modules.map((m) => m.id));
    for (const run of d.runs) for (const m of run.modules) expect(ids.has(m.id)).toBe(true);
    for (const u of d.uppers) expect(ids.has(u.id)).toBe(true);
    for (const m of d.island?.modules ?? []) expect(ids.has(m.id)).toBe(true);
    expect(spec.walls).toHaveLength(4);
    expect(spec.stats.openables).toBeGreaterThan(5);
  });

  it.each(kitchens)("%s: todas las medidas son finitas y positivas", (_n, req) => {
    const spec = buildSceneSpec(designFor(req));
    for (const { part } of allParts(spec)) {
      const values =
        part.kind === "box" || part.kind === "basin"
          ? [...part.size, ...part.pos]
          : part.kind === "cylinder"
            ? [part.radiusTop, part.radiusBottom, part.height, ...part.pos]
            : [part.length, part.depth, part.thickness, part.y, part.z0];
      for (const v of values) expect(Number.isFinite(v)).toBe(true);
      if (part.kind === "box" || part.kind === "basin") for (const v of part.size) expect(v).toBeGreaterThan(0);
    }
  });

  it.each(kitchens)("%s: los módulos quedan dentro de la estancia", (_n, req) => {
    const d = designFor(req);
    const spec = buildSceneSpec(d);
    const tol = 2;
    for (const m of spec.modules) {
      const o = toPlan(m, 0, 0);
      expect(o.x).toBeGreaterThanOrEqual(-tol);
      expect(o.x).toBeLessThanOrEqual(d.room.length + tol);
      expect(o.z).toBeGreaterThanOrEqual(-tol);
      expect(o.z).toBeLessThanOrEqual(d.room.width + tol);
    }
  });

  it.each(kitchens)("%s: los huecos de la pared coinciden con puertas y ventanas", (_n, req) => {
    const d = designFor(req);
    const spec = buildSceneSpec(d);
    const holes = spec.walls.flatMap((w) => w.holes.map((h) => ({ ...h, wall: w.wall })));
    expect(holes).toHaveLength(d.room.openings.length);
    for (const o of d.room.openings) {
      const h = holes.find((x) => x.id === o.id)!;
      expect(h.wall).toBe(o.wall);
      expect(h.u1 - h.u0).toBeCloseTo(o.width, 3);
    }
  });

  it("es determinista", () => {
    const d = designFor(islaRequest);
    expect(buildSceneSpec(d)).toEqual(buildSceneSpec(d));
  });

  it("la isla incluye encimera con vuelo y taburetes", () => {
    const d = designFor(islaRequest);
    const spec = buildSceneSpec(d);
    expect(spec.modules.some((m) => m.id === "isla-taburetes")).toBe(true);
    const slabs = allParts(spec).filter(({ part }) => part.kind === "slab" && part.z0 < 0);
    expect(slabs.length).toBeGreaterThan(0);
  });

  it("el fregadero recorta la encimera", () => {
    const spec = buildSceneSpec(designFor(linealRequest));
    const holes = allParts(spec).flatMap(({ part }) => (part.kind === "slab" ? part.holes : []));
    expect(holes.length).toBeGreaterThanOrEqual(1);
  });

  it("perfil gola y tirador: cambia las piezas sin tocar el diseño", () => {
    const d = designFor(lRequest);
    const conTirador = buildSceneSpec(d, { ...d.materials, doorStyle: "lisa", handle: "barra-negra" });
    const gola = buildSceneSpec(d, { ...d.materials, doorStyle: "gola", handle: "sin-tirador" });
    const count = (s: SceneSpec, slot: string) => allParts(s).filter(({ part }) => part.slot === slot).length;
    expect(count(conTirador, "handle")).toBeGreaterThan(0);
    expect(count(gola, "handle")).toBe(0);
    expect(count(gola, "gola")).toBeGreaterThan(0);
  });

  it("sin azulejo no genera zonas de azulejo", () => {
    const d = designFor(linealRequest);
    const spec = buildSceneSpec(d, { ...d.materials, tile: "pintura" });
    expect(spec.walls.every((w) => w.tiles.length === 0)).toBe(true);
    const withTiles = buildSceneSpec(d);
    expect(withTiles.walls.some((w) => w.tiles.length > 0)).toBe(true);
  });
});
