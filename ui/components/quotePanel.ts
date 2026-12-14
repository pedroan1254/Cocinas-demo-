import { brand } from "../../config/brand";
import { BUDGETS } from "../../config/catalog";
import type { KitchenDesign } from "../../schema/design";
import { buildCutList, estimateQuote, formatCm, formatDecimal, formatEuros, type CutList, type Quote } from "../../quote";
import { h, prefersReducedMotion } from "../dom";
import { getPricing } from "../pricingContext";

export interface QuoteSnapshot {
  quote: Quote;
  cutList: CutList;
}

const BUDGET_NOTES = {
  within: "Se ajusta al presupuesto indicado por el cliente",
  above: "Queda por encima del presupuesto indicado por el cliente",
  below: "Queda por debajo del presupuesto indicado por el cliente",
} as const;

/**
 * Pestaña «Presupuesto»: total orientativo, partidas y despiece.
 * `update(design)` recalcula y repinta; `getSnapshot()` devuelve el Quote y el CutList actuales.
 */
export function createQuotePanel() {
  let snapshot: QuoteSnapshot | null = null;
  let lastTotal: number | null = null;
  const el = h("div", { class: "quote" });

  function render(d: KitchenDesign, s: QuoteSnapshot) {
    const { quote, cutList } = s;
    const budget = BUDGETS.find((b) => b.id === d.brief.budget);

    const total = h("p", { class: "quote-hero__total" }, formatEuros(quote.total));
    if (lastTotal != null && lastTotal !== quote.total && !prefersReducedMotion()) total.classList.add("is-updated");
    lastTotal = quote.total;

    const hero = h(
      "section",
      { class: "quote-hero", "aria-labelledby": "quote-hero-title" },
      h("h2", { id: "quote-hero-title", class: "quote-hero__eyebrow" }, "Presupuesto orientativo"),
      total,
      h("p", { class: "quote-hero__vat" }, `IVA (${Math.round(quote.vatRate * 100)} %) incluido`),
      h("p", { class: "quote-hero__range" }, `Entre ${formatEuros(quote.rangeMin)} y ${formatEuros(quote.rangeMax)}`),
      quote.budgetFit
        ? h(
            "p",
            { class: `quote-hero__fit quote-hero__fit--${quote.budgetFit}` },
            BUDGET_NOTES[quote.budgetFit],
            budget ? h("span", { class: "quote-hero__budget" }, ` (${budget.label})`) : null,
          )
        : null,
    );

    const lines = h(
      "section",
      { class: "quote-block", "aria-labelledby": "quote-lines-title" },
      h("h2", { id: "quote-lines-title", class: "panel-title" }, "Qué incluye"),
      quote.lines.length
        ? h(
            "ul",
            { class: "quote-lines", role: "list" },
            ...quote.lines.map((l) =>
              h(
                "li",
                { class: "quote-line" },
                h("span", { class: "quote-line__text" }, h("span", { class: "quote-line__label" }, l.label), l.detail ? h("span", { class: "quote-line__detail" }, l.detail) : null),
                h("span", { class: "quote-line__amount" }, formatEuros(l.amount)),
              ),
            ),
          )
        : h("p", { class: "panel-lead" }, "Todavía no hay muebles que valorar."),
      h(
        "dl",
        { class: "quote-sums" },
        h("dt", {}, "Subtotal sin IVA"),
        h("dd", {}, formatEuros(quote.subtotal)),
        h("dt", {}, `IVA (${Math.round(quote.vatRate * 100)} %)`),
        h("dd", {}, formatEuros(quote.vat)),
        h("dt", { class: "quote-sums__total" }, "Total con IVA"),
        h("dd", { class: "quote-sums__total" }, formatEuros(quote.total)),
      ),
    );

    const foot = h(
      "footer",
      { class: "quote-foot" },
      h("p", {}, `Presupuesto orientativo, sin valor contractual. Precios con IVA (${Math.round(getPricing().vatRate * 100)} %), sujetos a medición y revisión en tienda.`),
      h("p", {}, h("span", { "aria-hidden": "true" }, "✦ "), brand.legal.aiNotice),
    );

    el.replaceChildren(hero, lines, cutListSection(cutList), foot);
    if (total.classList.contains("is-updated")) total.addEventListener("animationend", () => total.classList.remove("is-updated"), { once: true });
  }

  /** Despiece técnico: plegado, para consultarlo cuando haga falta. Conserva si estaba abierto. */
  let cutOpen = false;
  function cutListSection(c: CutList) {
    const th = (text: string, cls = "") => h("th", { scope: "col", class: cls }, text);
    const table = h(
      "table",
      { class: "quote-table" },
      h("caption", { class: "sr-only" }, "Despiece de módulos con sus medidas en centímetros"),
      h("thead", {}, h("tr", {}, th("Ref."), th("Zona"), th("Tipo"), th("Ancho × alto × fondo (cm)", "num"), th("Puertas", "num"), th("Cajones", "num"), th("Electrodoméstico"))),
      h(
        "tbody",
        {},
        ...c.items.map((i) =>
          h(
            "tr",
            {},
            h("th", { scope: "row" }, i.ref),
            h("td", {}, i.zone),
            h("td", {}, i.typeLabel),
            h("td", { class: "num" }, `${fmtNum(i.width)} × ${fmtNum(i.height)} × ${fmtNum(i.depth)}`),
            h("td", { class: "num" }, String(i.doors)),
            h("td", { class: "num" }, String(i.drawers)),
            h("td", {}, i.appliance ?? "—"),
          ),
        ),
      ),
    );
    const scroll = h("div", { class: "quote-scroll", tabindex: 0, role: "region", "aria-label": "Tabla del despiece. Si no cabe en pantalla, desplázala hacia los lados." }, table);

    const facts: [string, string][] = [];
    for (const p of c.countertops) {
      facts.push([`Encimera · ${p.zone}`, `${formatCm(p.length)} × ${formatCm(p.depth)}${p.cutouts.length ? ` · huecos: ${p.cutouts.join(", ").toLowerCase()}` : ""}`]);
    }
    facts.push(["Material de encimera", c.countertopMaterial]);
    facts.push(["Zócalo", formatCm(c.plinthLength)]);
    if (c.fillers && c.fillers.count > 0) facts.push(["Regletas y rellenos", `${c.fillers.count} · ${formatCm(c.fillers.width)}`]);
    facts.push(["Superficie de frentes", `${formatDecimal(c.frontsArea)} m² · ${c.frontFinish}, ${c.doorStyle.toLowerCase()}`]);
    facts.push(["Tiradores", c.handles > 0 ? `${c.handles} · ${c.handle}` : c.handle]);
    if (c.appliances.length) facts.push(["Electrodomésticos", c.appliances.map((a) => (a.count > 1 ? `${a.count} × ${a.label}` : a.label)).join(" · ")]);

    const det = h(
      "details",
      { class: "quote-cut" },
      h("summary", {}, h("span", { class: "quote-cut__title" }, "Despiece de módulos"), h("span", { class: "quote-cut__count" }, `${c.items.length} ${c.items.length === 1 ? "mueble" : "muebles"}`)),
      h("div", { class: "quote-cut__body" }, scroll, h("dl", { class: "quote-facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))),
    );
    det.open = cutOpen;
    det.addEventListener("toggle", () => {
      cutOpen = det.open;
    });
    return det;
  }

  return {
    el,
    /** Recalcula el presupuesto y el despiece con el diseño indicado y repinta el panel. */
    update(design: KitchenDesign): QuoteSnapshot {
      const cutList = buildCutList(design);
      const quote = estimateQuote(design, cutList, getPricing());
      snapshot = { quote, cutList };
      render(design, snapshot);
      return snapshot;
    },
    /** Último presupuesto y despiece calculados (null si aún no hay diseño). */
    getSnapshot(): QuoteSnapshot | null {
      return snapshot;
    },
    getQuote(): Quote | null {
      return snapshot?.quote ?? null;
    },
    getCutList(): CutList | null {
      return snapshot?.cutList ?? null;
    },
  };
}

const fmtNum = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export type QuotePanel = ReturnType<typeof createQuotePanel>;
