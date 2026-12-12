import type { WallId } from "../../schema/design";
import type { DesignRequest } from "../../schema/request";

const NS = "http://www.w3.org/2000/svg";
const WALL_LABEL: Record<WallId, string> = { A: "fondo", B: "derecha", C: "frente", D: "izquierda" };

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

/** Punto (en planta) a `offset` cm de la esquina izquierda de la pared, mirando desde dentro. */
function wallPoint(L: number, W: number, wall: WallId, offset: number): [number, number] {
  switch (wall) {
    case "A":
      return [offset, 0];
    case "B":
      return [L, offset];
    case "C":
      return [L - offset, W];
    case "D":
      return [0, W - offset];
  }
}

/** Normal hacia el interior de la estancia. */
const INWARD: Record<WallId, [number, number]> = { A: [0, 1], B: [-1, 0], C: [0, -1], D: [1, 0] };

/**
 * Plano en planta (SVG) que se actualiza mientras el cliente escribe:
 * paredes A–D, puertas, ventanas, tomas y cotas generales.
 */
export function createPlanPreview() {
  const svg = el("svg", { class: "plan-preview__svg", role: "img" }) as SVGSVGElement;
  const title = el("title", {});
  const desc = el("desc", {});
  const figure = document.createElement("figure");
  figure.className = "plan-preview";
  figure.append(svg);
  const legend = document.createElement("figcaption");
  legend.className = "plan-preview__legend";
  for (const [cls, text] of [
    ["window", "Ventana"],
    ["door", "Puerta"],
    ["water", "Agua"],
    ["drain", "Desagüe"],
    ["extraction", "Humos"],
  ] as const) {
    const item = document.createElement("span");
    item.className = `legend-item legend-item--${cls}`;
    item.textContent = text;
    legend.append(item);
  }
  figure.append(legend);

  function update(req: DesignRequest) {
    const { room } = req;
    const L = Number.isFinite(room.length) && room.length > 0 ? room.length : 300;
    const W = Number.isFinite(room.width) && room.width > 0 ? room.width : 250;
    const span = Math.max(L, W);
    const pad = span * 0.17;
    const fs = span / 21;
    const wallT = Math.max(6, span / 55);
    svg.setAttribute("viewBox", `${-pad} ${-pad} ${L + pad * 2} ${W + pad * 2}`);
    svg.replaceChildren(title, desc);
    title.textContent = `Plano de la estancia: ${Math.round(L)} × ${Math.round(W)} cm`;
    desc.textContent = `${room.openings.filter((o) => o.kind === "window").length} ventanas y ${room.openings.filter((o) => o.kind === "door").length} puertas.`;

    svg.append(el("rect", { x: 0, y: 0, width: L, height: W, class: "pp-floor" }));
    svg.append(el("rect", { x: -wallT / 2, y: -wallT / 2, width: L + wallT, height: W + wallT, class: "pp-wall", "stroke-width": wallT }));

    const wallLen = (w: WallId) => (w === "A" || w === "C" ? L : W);

    // Huecos.
    for (const o of room.openings) {
      if (!Number.isFinite(o.offset) || !Number.isFinite(o.width)) continue;
      const len = wallLen(o.wall);
      const a = Math.max(0, Math.min(len, o.offset));
      const b = Math.max(0, Math.min(len, o.offset + o.width));
      if (b - a < 1) continue;
      const p0 = wallPoint(L, W, o.wall, a);
      const p1 = wallPoint(L, W, o.wall, b);
      svg.append(el("line", { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: "pp-gap", "stroke-width": wallT + 2 }));
      if (o.kind === "window") {
        svg.append(el("line", { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: "pp-window", "stroke-width": wallT * 0.55 }));
        svg.append(el("line", { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: "pp-window-glass", "stroke-width": wallT * 0.12 }));
      } else {
        const [nx, ny] = INWARD[o.wall];
        const r = b - a;
        const tip: [number, number] = [p0[0] + nx * r, p0[1] + ny * r];
        // Hoja abierta hacia el interior y su barrido (la planta conserva la orientación, el sentido es siempre el mismo).
        svg.append(el("line", { x1: p0[0], y1: p0[1], x2: tip[0], y2: tip[1], class: "pp-door-leaf" }));
        svg.append(el("path", { d: `M${tip[0]} ${tip[1]} A${r} ${r} 0 0 0 ${p1[0]} ${p1[1]}`, class: "pp-door-swing" }));
      }
    }

    // Tomas.
    const util = room.utilities;
    const dots: [keyof typeof util, string][] = [
      ["water", "pp-water"],
      ["drain", "pp-drain"],
      ["extraction", "pp-extraction"],
    ];
    for (const [key, cls] of dots) {
      const u = util[key];
      if (!Number.isFinite(u.offset)) continue;
      const len = wallLen(u.wall);
      const [x, y] = wallPoint(L, W, u.wall, Math.max(0, Math.min(len, u.offset)));
      const [nx, ny] = INWARD[u.wall];
      const k = key === "drain" ? 2.1 : 1;
      svg.append(el("circle", { cx: x + nx * fs * 0.75 * k, cy: y + ny * fs * 0.75 * k, r: fs * 0.42, class: cls }));
    }

    // Letras de pared.
    const labels: [WallId, number, number][] = [
      ["A", L / 2, -pad * 0.42],
      ["B", L + pad * 0.42, W / 2],
      ["C", L / 2, W + pad * 0.42],
      ["D", -pad * 0.42, W / 2],
    ];
    for (const [w, x, y] of labels) {
      svg.append(el("circle", { cx: x, cy: y, r: fs * 0.85, class: "pp-badge" }));
      svg.append(el("text", { x, y, class: "pp-badge-text", "font-size": fs, "dominant-baseline": "central", "text-anchor": "middle" }, w));
    }
    svg.append(el("text", { x: L / 2 + fs * 1.3, y: -pad * 0.42, class: "pp-wall-name", "font-size": fs * 0.72, "dominant-baseline": "central" }, WALL_LABEL.A));

    // Cotas generales.
    const dimY = W + pad * 0.78;
    svg.append(el("path", { d: `M0 ${dimY}H${L}M0 ${dimY - fs * 0.4}V${dimY + fs * 0.4}M${L} ${dimY - fs * 0.4}V${dimY + fs * 0.4}`, class: "pp-dim" }));
    svg.append(el("text", { x: L * 0.78, y: dimY - fs * 0.35, class: "pp-dim-text", "font-size": fs * 0.8, "text-anchor": "middle" }, `${Math.round(L)} cm`));
    const dimX = L + pad * 0.78;
    svg.append(el("path", { d: `M${dimX} 0V${W}M${dimX - fs * 0.4} 0H${dimX + fs * 0.4}M${dimX - fs * 0.4} ${W}H${dimX + fs * 0.4}`, class: "pp-dim" }));
    svg.append(
      el(
        "text",
        { x: dimX - fs * 0.35, y: W * 0.78, class: "pp-dim-text", "font-size": fs * 0.8, "text-anchor": "middle", transform: `rotate(-90 ${dimX - fs * 0.35} ${W * 0.78})` },
        `${Math.round(W)} cm`,
      ),
    );
  }

  return { element: figure, update };
}
