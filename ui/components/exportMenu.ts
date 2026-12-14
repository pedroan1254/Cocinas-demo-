import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { disclosure } from "./disclosure";

export interface ExportItem {
  id: string;
  label: string;
  icon: string;
  run: () => void;
}

/** Menú «Exportar»: agrupa las salidas del diseño (imagen, plano SVG, impresión) tras un único botón. */
export function createExportMenu(items: ExportItem[]) {
  const panelId = nextId("export-menu");
  const buttons = new Map<string, HTMLButtonElement>();
  const rows = new Map<string, HTMLLIElement>();
  const panel = h("div", { class: "menu__panel", id: panelId, hidden: true });
  const trigger = h(
    "button",
    { type: "button", class: "btn btn--ghost btn--sm menu__trigger", "aria-expanded": "false", "aria-controls": panelId },
    svgIcon(ICONS.download),
    h("span", {}, "Exportar"),
    svgIcon(ICONS.chevron, "icon menu__chevron"),
  );
  const el = h("div", { class: "menu ws-export" }, trigger, panel);
  const menu = disclosure(el, trigger, panel);
  for (const it of items) {
    const b = h(
      "button",
      {
        type: "button",
        class: "menu__item",
        onclick: () => {
          menu.close(true);
          it.run();
        },
      },
      svgIcon(it.icon),
      h("span", {}, it.label),
    );
    const li = h("li", {}, b);
    buttons.set(it.id, b);
    rows.set(it.id, li);
  }
  panel.append(h("ul", { class: "menu__list", role: "list" }, ...rows.values()));
  return {
    el,
    /** Muestra u oculta una opción (p. ej. la imagen solo existe en la vista 3D). */
    setVisible(id: string, visible: boolean) {
      rows.get(id)!.hidden = !visible;
    },
    setEnabled(id: string, enabled: boolean) {
      buttons.get(id)!.disabled = !enabled;
    },
  };
}
