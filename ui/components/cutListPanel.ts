import { brand } from "../../config/brand";
import type { KitchenDesign } from "../../schema/design";
import { buildCutList, formatCm, formatDecimal, type CutList } from "../../quote";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";

/**
 * Pestaña «Despiece»: lista de módulos con sus medidas en cm y los datos de encimera, zócalo y frentes.
 * `update(design)` recalcula y repinta; `getCutList()` devuelve el despiece actual.
 */
export function createCutListPanel() {
  let cutList: CutList | null = null;
  const el = h("div", { class: "cutlist" });

  function render(c: CutList) {
    const foot = h("footer", { class: "cutlist-foot" }, h("p", {}, svgIcon(ICONS.info), brand.legal.aiNotice));
    el.replaceChildren(cutListSection(c), foot);
  }

  function cutListSection(c: CutList) {
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const list = h(
      "ul",
      { class: "cutlist-items", role: "list", "aria-label": "Módulos del despiece con sus medidas en centímetros" },
      ...c.items.map((i) => {
        const detail = [i.zone, plural(i.doors, "puerta", "puertas"), plural(i.drawers, "cajón", "cajones"), i.appliance].filter(Boolean).join(" · ");
        return h(
          "li",
          { class: "cutlist-item" },
          h(
            "p",
            { class: "cutlist-item__main" },
            h("span", { class: "cutlist-item__ref" }, i.ref),
            h("span", { class: "cutlist-item__name" }, i.typeLabel),
            h("span", { class: "cutlist-item__dims" }, `${fmtNum(i.width)} × ${fmtNum(i.height)} × ${fmtNum(i.depth)} cm`),
          ),
          h("p", { class: "cutlist-item__detail" }, detail),
        );
      }),
    );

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

    const totals = h(
      "dl",
      { class: "cutlist-totals" },
      h("div", {}, h("dt", {}, "Muebles"), h("dd", {}, String(c.items.length))),
      h("div", {}, h("dt", {}, "Zócalo"), h("dd", {}, formatCm(c.plinthLength))),
      h("div", {}, h("dt", {}, "Encimera"), h("dd", {}, formatCm(c.countertops.reduce((a, p) => a + p.length, 0)))),
      h("div", {}, h("dt", {}, "Frentes"), h("dd", {}, `${formatDecimal(c.frontsArea)} m²`)),
    );

    return h(
      "section",
      { class: "cutlist-block", "aria-labelledby": "cutlist-title" },
      h("h2", { id: "cutlist-title", class: "panel-title" }, "Despiece de módulos"),
      h("p", { class: "panel-lead" }, `${c.items.length} ${c.items.length === 1 ? "mueble" : "muebles"} con sus medidas en centímetros.`),
      totals,
      list,
      h("dl", { class: "cutlist-facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    );
  }

  return {
    el,
    /** Recalcula el despiece con el diseño indicado y repinta el panel. */
    update(design: KitchenDesign): CutList {
      cutList = buildCutList(design);
      render(cutList);
      return cutList;
    },
    /** Último despiece calculado (null si aún no hay diseño). */
    getCutList(): CutList | null {
      return cutList;
    },
  };
}

const fmtNum = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export type CutListPanel = ReturnType<typeof createCutListPanel>;
