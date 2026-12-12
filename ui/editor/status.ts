import type { KitchenDesign } from "../../schema/design";
import { validateDesign } from "../../validation";
import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { issueTarget } from "./issues";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Chip de comprobación en vivo: «Todo correcto» o «2 avisos · 1 error», con la lista desplegable. */
export function createStatus(onPick: (id: string) => void) {
  const panelId = nextId("ed-issues");
  const label = h("span", { class: "ed-status__label" });
  const icon = h("span", { class: "ed-status__icon", "aria-hidden": "true" });
  const chip = h(
    "button",
    { type: "button", class: "ed-status__chip", "aria-expanded": "false", "aria-controls": panelId, onclick: () => toggle() },
    icon,
    label,
    svgIcon(ICONS.chevron, "icon ed-status__chev"),
  );
  const list = h("ul", { class: "ed-issues", role: "list" });
  const panel = h("div", { class: "ed-status__panel", id: panelId, hidden: true }, list);
  const el = h("div", { class: "ed-status" }, chip, panel);
  let open = false;
  let counts = { errors: 0, warnings: 0 };

  function toggle(force?: boolean) {
    open = force ?? !open;
    if (counts.errors + counts.warnings === 0) open = false;
    chip.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
  }

  return {
    el,
    /** Recalcula con las reglas compartidas. Devuelve el resumen en texto para anunciarlo. */
    update(d: KitchenDesign) {
      const report = validateDesign(d);
      counts = { errors: report.errors.length, warnings: report.warnings.length };
      const parts: string[] = [];
      if (counts.warnings) parts.push(plural(counts.warnings, "aviso", "avisos"));
      if (counts.errors) parts.push(plural(counts.errors, "error", "errores"));
      const text = parts.length ? parts.join(" · ") : "Todo correcto";
      label.textContent = text;
      const state = counts.errors ? "error" : counts.warnings ? "warn" : "ok";
      el.dataset.state = state;
      icon.replaceChildren(svgIcon(state === "ok" ? ICONS.check : ICONS.alert));
      chip.setAttribute("aria-label", parts.length ? `Comprobación en vivo: ${text}. ${open ? "Ocultar" : "Ver"} detalle` : "Comprobación en vivo: todo correcto");
      chip.setAttribute("aria-haspopup", "false");
      list.replaceChildren(
        ...[...report.errors, ...report.warnings].map((issue) => {
          const target = issueTarget(d, issue);
          const badge = h("span", { class: `ed-issue__badge ed-issue__badge--${issue.severity}` }, issue.severity === "error" ? "Error" : "Aviso");
          const inner = [badge, h("span", { class: "ed-issue__text" }, issue.message)];
          return h(
            "li",
            { class: "ed-issue-row" },
            target
              ? h("button", { type: "button", class: "ed-issue", title: "Seleccionar el mueble afectado", onclick: () => onPick(target) }, ...inner)
              : h("div", { class: "ed-issue ed-issue--plain" }, ...inner),
          );
        }),
      );
      if (!parts.length) toggle(false);
      else chip.setAttribute("aria-expanded", String(open));
      panel.hidden = !open;
      return parts.length ? text : "Todo correcto";
    },
    close: () => toggle(false),
  };
}

export type StatusChip = ReturnType<typeof createStatus>;
