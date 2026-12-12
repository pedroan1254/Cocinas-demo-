import { describe, expect, it } from "vitest";
import { floorPlanSvg } from "../ui/components/floorPlan";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { linealRequest, lRequest, islaRequest } from "./fixtures/requests";
import { designFor } from "./helpers";

const uRequest: DesignRequest = {
  ...lRequest,
  room: { ...lRequest.room, length: 480, width: 380 },
  brief: { ...lRequest.brief, layout: "u" },
};

const designs: Record<string, KitchenDesign> = {
  lineal: designFor(linealRequest),
  l: designFor(lRequest),
  u: designFor(uRequest),
  isla: designFor(islaRequest),
};

const moduleCount = (d: KitchenDesign) => d.runs.reduce((a, r) => a + r.modules.length, 0) + (d.island?.modules.length ?? 0);
const count = (svg: string, re: RegExp) => (svg.match(re) ?? []).length;

describe("planta acotada", () => {
  for (const [name, d] of Object.entries(designs)) {
    describe(name, () => {
      const svg = floorPlanSvg(d);
      it("es un SVG válido y accesible", () => {
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain("viewBox=");
        expect(svg).toContain('role="img"');
        expect(svg).toContain("<title");
        expect(svg).toContain("<desc");
      });
      it("dibuja un rectángulo por módulo", () => {
        expect(count(svg, /data-module-id="/g)).toBe(moduleCount(d));
      });
      it("incluye las cotas generales de la sala", () => {
        expect(svg).toContain(`>${d.room.length}<`);
        expect(svg).toContain(`>${d.room.width}<`);
      });
      it("en compacto no hay cotas por módulo ni leyenda de nota", () => {
        const c = floorPlanSvg(d, { compact: true });
        expect(c).not.toContain("fp-mod-label");
        expect(c).not.toContain("fp-dim");
        expect(count(c, /data-module-id="/g)).toBe(moduleCount(d));
      });
      it("no menciona al proveedor", () => {
        expect(svg.toLowerCase()).not.toMatch(/claude|anthropic/);
      });
    });
  }

  it("la isla incluye taburetes y distancias", () => {
    const svg = floorPlanSvg(designs.isla!);
    expect(svg).toContain("fp-island");
    expect(svg).toContain("fp-dim--gap");
  });

  it("escapa el título", () => {
    const svg = floorPlanSvg(designs.lineal!, { title: `<script>alert("x")</script> & 'y'` });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
  });

  it("genera ids distintos en cada llamada", () => {
    const ids = (s: string) => [...s.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const a = ids(floorPlanSvg(designs.l!));
    const b = ids(floorPlanSvg(designs.l!));
    expect(a.length).toBeGreaterThan(0);
    expect(a.filter((x) => b.includes(x))).toEqual([]);
  });
});
