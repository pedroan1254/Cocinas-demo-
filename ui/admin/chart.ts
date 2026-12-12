import { h, nextId } from "../dom";
import type { UsageDay } from "./api";
import { fmtDayLong, fmtDayShort, fmtInt, fmtUsd } from "./format";

export type Metric = "calls" | "cost";

const NS = "http://www.w3.org/2000/svg";
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

/** Escala «bonita»: devuelve el máximo redondeado y el paso para ~4 intervalos. */
function niceScale(max: number, intervals = 4, integer = false): { top: number; step: number } {
  if (max <= 0) return integer ? { top: 4, step: 1 } : { top: 1, step: 0.25 };
  let step = max / intervals;
  const pow = Math.pow(10, Math.floor(Math.log10(step)));
  const f = step / pow;
  step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  if (integer && step < 1) step = 1;
  return { top: Math.ceil(max / step) * step, step };
}

const axisUsd = (n: number) => (n === 0 ? "0" : n < 1 ? `${n.toLocaleString("es-ES", { maximumFractionDigits: 2 })} US$` : `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })} US$`);

export interface UsageChart {
  el: HTMLElement;
  setMetric(m: Metric): void;
  destroy(): void;
}

/**
 * Gráfico de barras propio (SVG). Una sola serie (por eso sin leyenda): llamadas o coste por día.
 * Teclado: flechas, Inicio y Fin recorren los días; Esc oculta el detalle. Tabla alternativa aparte.
 */
export function createUsageChart(days: UsageDay[], initial: Metric = "calls"): UsageChart {
  let metric: Metric = initial;
  let active = -1;
  const descId = nextId("chart-d");
  const wrap = h("div", { class: "chart", tabindex: 0, role: "group", "aria-label": "Gráfico de barras del uso diario", "aria-describedby": descId });
  const live = h("p", { id: descId, class: "sr-only", "aria-live": "polite" }, "Usa las flechas izquierda y derecha para recorrer los días.");
  const tip = h("div", { class: "chart__tip", hidden: true, "aria-hidden": "true" });
  const empty = h("p", { class: "chart__empty", hidden: true }, "Sin actividad en este periodo.");
  let svg: SVGSVGElement | null = null;
  let geo = { left: 0, step: 0, width: 0, plotTop: 0, plotH: 0, height: 0 };

  const value = (d: UsageDay) => (metric === "calls" ? d.calls : d.costUsd);
  const label = (d: UsageDay) => (metric === "calls" ? `${fmtInt(d.calls)} ${d.calls === 1 ? "llamada" : "llamadas"}` : fmtUsd(d.costUsd));

  function draw() {
    const width = Math.max(280, Math.floor(wrap.clientWidth || 600));
    const compact = width < 520;
    const height = compact ? 220 : 280;
    const left = metric === "cost" ? (compact ? 58 : 66) : 40;
    const right = 8;
    const top = 12;
    const bottom = 30;
    const plotW = width - left - right;
    const plotH = height - top - bottom;
    const max = Math.max(0, ...days.map(value));
    const { top: yMax, step: yStep } = niceScale(max, compact ? 3 : 4, metric === "calls");
    const step = plotW / days.length;
    const bw = Math.max(3, Math.min(22, step * 0.62));
    geo = { left, step, width, plotTop: top, plotH, height };
    const y = (v: number) => top + plotH - (v / yMax) * plotH;

    const s = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true", focusable: "false", class: "chart__svg" });
    const grid = svgEl("g", { class: "chart__grid" });
    for (let v = 0; v <= yMax + yStep / 2; v += yStep) {
      const yy = Math.round(y(v)) + 0.5;
      grid.append(svgEl("line", { x1: left, x2: width - right, y1: yy, y2: yy, class: v === 0 ? "chart__axis" : "chart__gridline" }));
      const t = svgEl("text", { x: left - 8, y: yy + 4, "text-anchor": "end", class: "chart__tick" });
      t.textContent = metric === "calls" ? fmtInt(v) : axisUsd(Math.round(v * 1000) / 1000);
      grid.append(t);
    }
    s.append(grid);

    const bars = svgEl("g", { class: "chart__bars" });
    days.forEach((d, i) => {
      const v = value(d);
      const bh = v > 0 ? Math.max(2, (v / yMax) * plotH) : 0;
      if (!bh) return;
      const x = left + i * step + (step - bw) / 2;
      const r = Math.min(4, bw / 2, bh);
      const yy = top + plotH - bh;
      // Barra con extremo superior redondeado, anclada a la línea base.
      const path = `M${x},${top + plotH} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${top + plotH} Z`;
      bars.append(svgEl("path", { d: path, class: "chart__bar", "data-i": i }));
    });
    s.append(bars);

    // Etiquetas del eje X: unas 5-6, siempre incluyendo el último día.
    const every = compact ? 7 : 5;
    const xl = svgEl("g", { class: "chart__xlabels" });
    days.forEach((d, i) => {
      if ((days.length - 1 - i) % every !== 0) return;
      const t = svgEl("text", { x: left + i * step + step / 2, y: height - 8, "text-anchor": i === days.length - 1 && compact ? "end" : "middle", class: "chart__tick" });
      t.textContent = fmtDayShort(d.day);
      xl.append(t);
    });
    s.append(xl);

    svg?.remove();
    svg = s;
    wrap.prepend(s);
    empty.hidden = max > 0;
    show(active, false);
  }

  function show(i: number, announce: boolean) {
    active = i;
    svg?.querySelectorAll(".chart__bar").forEach((b) => b.classList.toggle("is-active", Number(b.getAttribute("data-i")) === i));
    svg?.querySelector(".chart__cursor")?.remove();
    if (i < 0 || i >= days.length) {
      tip.hidden = true;
      return;
    }
    const d = days[i]!;
    const cx = geo.left + i * geo.step + geo.step / 2;
    const cursor = svgEl("rect", { x: geo.left + i * geo.step, y: geo.plotTop, width: geo.step, height: geo.plotH, class: "chart__cursor" });
    svg?.prepend(cursor);
    tip.replaceChildren(
      h("strong", {}, fmtDayLong(d.day)),
      h("span", { class: "chart__tip-main" }, label(d)),
      h("span", {}, `${fmtInt(d.failed)} con error`),
      metric === "calls" ? h("span", {}, fmtUsd(d.costUsd)) : h("span", {}, `${fmtInt(d.calls)} ${d.calls === 1 ? "llamada" : "llamadas"}`),
    );
    tip.hidden = false;
    const tw = tip.offsetWidth;
    // Junto a la columna (a la derecha si cabe, si no a la izquierda), dentro de la zona del gráfico.
    const gap = geo.step / 2 + 10;
    const left = cx + gap + tw <= geo.width ? cx + gap : Math.max(0, cx - gap - tw);
    tip.style.left = `${left}px`;
    tip.style.top = `${geo.plotTop + 4}px`;
    if (announce) live.textContent = `${fmtDayLong(d.day)}: ${label(d)}, ${d.failed} con error.`;
  }

  const indexAt = (clientX: number) => {
    const rect = wrap.getBoundingClientRect();
    return Math.floor((clientX - rect.left - geo.left) / geo.step);
  };
  wrap.addEventListener("pointermove", (e) => {
    const i = indexAt(e.clientX);
    show(i >= 0 && i < days.length ? i : -1, false);
  });
  wrap.addEventListener("pointerleave", () => {
    if (document.activeElement !== wrap) show(-1, false);
  });
  wrap.addEventListener("pointerdown", (e) => {
    const i = indexAt(e.clientX);
    if (i >= 0 && i < days.length) show(i, false);
  });
  wrap.addEventListener("focus", () => show(active < 0 ? days.length - 1 : active, true));
  wrap.addEventListener("blur", () => show(-1, false));
  wrap.addEventListener("keydown", (e) => {
    let i = active < 0 ? days.length - 1 : active;
    if (e.key === "ArrowLeft") i = Math.max(0, i - 1);
    else if (e.key === "ArrowRight") i = Math.min(days.length - 1, i + 1);
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = days.length - 1;
    else if (e.key === "Escape") return show(-1, false);
    else return;
    e.preventDefault();
    show(i, true);
  });

  wrap.append(tip, empty, live);
  const ro = new ResizeObserver(() => {
    if (wrap.isConnected && Math.abs((wrap.clientWidth || 0) - geo.width) > 1) draw();
  });
  ro.observe(wrap);
  queueMicrotask(draw);
  // Si aún no está en el DOM, se dibuja en cuanto el ResizeObserver tenga medida.

  return {
    el: wrap,
    setMetric(m) {
      metric = m;
      draw();
    },
    destroy: () => ro.disconnect(),
  };
}

/** Tabla alternativa con los mismos datos (para lectores de pantalla y copia). */
export function usageTable(days: UsageDay[]): HTMLTableElement {
  const th = (t: string, scope = "col") => h("th", { scope, class: scope === "row" ? "" : "num" }, t);
  return h(
    "table",
    { class: "table table--compact" },
    h("caption", { class: "sr-only" }, "Uso diario de los últimos 30 días"),
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Día"), th("Llamadas"), th("Con error"), th("Diseños"), th("Ajustes"), th("Variantes"), th("Coste"))),
    h(
      "tbody",
      {},
      ...[...days].reverse().map((d) =>
        h(
          "tr",
          {},
          th(fmtDayLong(d.day), "row"),
          h("td", { class: "num" }, fmtInt(d.calls)),
          h("td", { class: "num" }, fmtInt(d.failed)),
          h("td", { class: "num" }, fmtInt(d.designs)),
          h("td", { class: "num" }, fmtInt(d.refines)),
          h("td", { class: "num" }, fmtInt(d.variants)),
          h("td", { class: "num" }, fmtUsd(d.costUsd)),
        ),
      ),
    ),
  );
}
