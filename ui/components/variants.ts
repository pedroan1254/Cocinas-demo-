import { brand } from "../../config/brand";
import type { KitchenDesign } from "../../schema/design";
import { requestVariants, type ProgressStep, type Quota } from "../api";
import { ApiError } from "../api";
import { formatNumber, h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { floorPlanElement } from "./floorPlan";
import { designStats, layoutSignature } from "./stats";

const SLOTS = ["Equilibrada", "Más almacenaje", "Más encimera libre"] as const;

const STEP_TEXT: Record<ProgressStep, string> = {
  analyzing: "Analizando tu cocina…",
  generating: `${brand.assistant.name} está diseñando…`,
  validating: "Validando medidas…",
  fixing: "Afinando detalles…",
  done: "Terminando…",
};

export interface VariantsDialogOptions {
  getDesign: () => KitchenDesign | null;
  /** Se llama al elegir una variante; el espacio de trabajo apila deshacer, la aplica y enfoca el título. */
  onApply: (design: KitchenDesign) => void;
  /** Informa del cupo de variantes restante tras la petición. */
  onQuota: (q: Quota) => void;
}

interface Card {
  root: HTMLElement;
  thumb: HTMLElement;
  status: HTMLElement;
  facts: HTMLElement;
  note: HTMLElement;
  action: HTMLElement;
  label: HTMLElement;
  design: KitchenDesign | null;
  name: string;
}

/** Diálogo modal con tres variantes del diseño actual, a medida que llegan. */
export function createVariantsDialog(opts: VariantsDialogOptions) {
  let controller: AbortController | null = null;
  let base: KitchenDesign | null = null;
  const titleId = nextId("variants-title");
  const descId = nextId("variants-desc");

  const quotaEl = h("p", { class: "variants__quota" });
  const errorText = h("span", {});
  const errorEl = h("p", { class: "variants__error", role: "alert", hidden: true }, svgIcon(ICONS.alert), errorText);
  const cards: Card[] = SLOTS.map((name, i) => buildCard(name, i));
  const grid = h("div", { class: "variants__grid" }, ...cards.map((c) => c.root));

  const closeBtn = h("button", { type: "button", class: "btn btn--ghost btn--sm", onclick: () => dialog.close() }, "Cerrar");
  const dialog = h(
    "dialog",
    { class: "variants-dialog", "aria-labelledby": titleId, "aria-describedby": descId },
    h(
      "div",
      { class: "variants" },
      h(
        "div",
        { class: "variants__head" },
        h("div", {}, h("h2", { id: titleId, class: "variants__title" }, "Tres variantes de tu cocina"), h("p", { id: descId, class: "variants__lead" }, "Misma sala y mismos acabados, con distinta composición. Elige una; podrás deshacerlo.")),
        h("button", { type: "button", class: "icon-btn", "aria-label": "Cerrar variantes", onclick: () => dialog.close() }, svgIcon(ICONS.close)),
      ),
      errorEl,
      grid,
      h("div", { class: "variants__foot" }, quotaEl, closeBtn),
    ),
  );
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    controller?.abort();
    controller = null;
  });
  // Un clic en el fondo (fuera de la caja) cierra.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  function buildCard(name: string, index: number): Card {
    const label = h("h3", { class: "variant-card__label" }, name);
    const status = h("p", { class: "variant-card__status", role: "status" }, "En cola…");
    const thumb = h("div", { class: "variant-card__thumb is-loading" }, h("div", { class: "variant-card__spinner", "aria-hidden": "true" }), status);
    const facts = h("dl", { class: "variant-card__facts", hidden: true });
    const note = h("p", { class: "variant-card__note", hidden: true });
    const action = h("div", { class: "variant-card__action" });
    const root = h("article", { class: "variant-card", "aria-busy": "true", style: `--i:${index}` }, label, thumb, note, facts, action);
    return { root, thumb, status, facts, note, action, label, design: null, name };
  }

  function resetCard(c: Card) {
    c.design = null;
    c.label.textContent = c.name;
    c.root.setAttribute("aria-busy", "true");
    c.root.classList.remove("is-error", "is-ready");
    c.thumb.className = "variant-card__thumb is-loading";
    c.status.textContent = "En cola…";
    c.thumb.replaceChildren(h("div", { class: "variant-card__spinner", "aria-hidden": "true" }), c.status);
    c.facts.hidden = true;
    c.facts.replaceChildren();
    c.note.hidden = true;
    c.note.textContent = "";
    c.action.replaceChildren();
  }

  function fillReady(c: Card, index: number, design: KitchenDesign, label: string) {
    c.design = design;
    c.label.textContent = label;
    c.root.setAttribute("aria-busy", "false");
    c.root.classList.add("is-ready");
    c.thumb.className = "variant-card__thumb";
    const plan = floorPlanElement(design, { compact: true, title: `Planta de la variante ${label}` });
    c.thumb.replaceChildren(plan);
    const s = designStats(design);
    const rows: [string, string][] = [
      ["Módulos", String(s.modules)],
      ["Encimera", `${formatNumber(s.counterCm / 100, 2)} m`],
      ["Muebles altos", String(s.uppers)],
      ["Columnas", String(s.talls)],
    ];
    c.facts.replaceChildren(...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
    c.facts.hidden = false;
    const apply = h(
      "button",
      { type: "button", class: "btn btn--ghost btn--sm", "data-variant": index, onclick: () => opts.onApply(design) },
      svgIcon(ICONS.check),
      h("span", {}, "Usar esta variante"),
    );
    c.action.replaceChildren(apply);
  }

  function fillError(c: Card, label: string, message: string) {
    c.design = null;
    c.label.textContent = label;
    c.root.setAttribute("aria-busy", "false");
    c.root.classList.add("is-error");
    c.thumb.className = "variant-card__thumb is-error";
    c.thumb.replaceChildren(svgIcon(ICONS.alert, "icon variant-card__icon"), h("p", { class: "variant-card__msg" }, message));
    c.action.replaceChildren();
  }

  /** Marca duplicados con el diseño actual o con una variante anterior. */
  function markDuplicates() {
    const current = base ? layoutSignature(base) : "";
    cards.forEach((c, i) => {
      if (!c.design) return;
      const sig = layoutSignature(c.design);
      let text = "";
      let sameAsCurrent = false;
      if (sig === current) {
        text = "Coincide con tu diseño actual";
        sameAsCurrent = true;
      } else {
        const j = cards.findIndex((o, k) => k < i && o.design && layoutSignature(o.design) === sig);
        if (j >= 0) text = `Coincide con ${cards[j]!.label.textContent}`;
      }
      c.note.hidden = !text;
      c.note.replaceChildren(...(text ? [svgIcon(ICONS.info), text] : []));
      if (sameAsCurrent) {
        c.action.replaceChildren(h("button", { type: "button", class: "btn btn--ghost btn--sm", disabled: true }, "Es tu diseño actual"));
      }
    });
  }

  function setQuotaText(q: Quota | null, pendingRequest: boolean) {
    if (!q) {
      quotaEl.textContent = "";
      return;
    }
    const left = pendingRequest ? Math.max(0, q.remaining - 1) : q.remaining;
    quotaEl.textContent = left === 0 ? "Has usado todas las variantes de hoy." : `Te quedan ${left} ${left === 1 ? "consulta" : "consultas"} de variantes hoy.`;
  }

  async function open(quota: Quota | null) {
    const design = opts.getDesign();
    if (!design || dialog.open) return;
    base = design;
    cards.forEach(resetCard);
    errorEl.hidden = true;
    errorText.textContent = "";
    setQuotaText(quota, true);
    dialog.showModal();
    closeBtn.focus({ preventScroll: true });
    controller = new AbortController();
    const ctl = controller;
    let failed = 0;
    let arrived = 0;
    try {
      const { quota: q } = await requestVariants(design, {
        signal: ctl.signal,
        onProgress: (index, step) => {
          const c = cards[index];
          if (c && !c.design && !c.root.classList.contains("is-error")) c.status.textContent = STEP_TEXT[step] ?? STEP_TEXT.analyzing;
        },
        onVariant: (v) => {
          const c = cards[v.index];
          if (!c) return;
          arrived++;
          fillReady(c, v.index, v.design, v.label || c.name);
          markDuplicates();
        },
        onVariantError: (e) => {
          const c = cards[e.index];
          if (!c) return;
          failed++;
          fillError(c, e.label || c.name, e.message);
        },
      });
      if (q) {
        opts.onQuota(q);
        setQuotaText(q, false);
      }
      // Tarjetas que no llegaron (conexión cortada sin aviso): se marcan como fallidas.
      cards.forEach((c) => {
        if (!c.design && !c.root.classList.contains("is-error")) fillError(c, c.name, "Esta variante no ha llegado. Cierra y vuelve a intentarlo.");
      });
      if (arrived === 0 && failed === 0) showError("No hemos podido generar las variantes. Inténtalo de nuevo.");
    } catch (err) {
      if (ctl.signal.aborted) return;
      cards.forEach((c) => {
        if (!c.design && !c.root.classList.contains("is-error")) fillError(c, c.name, "No se ha podido generar.");
      });
      showError(err instanceof ApiError ? err.message : "No hemos podido generar las variantes. Inténtalo de nuevo.");
    }
  }

  function showError(message: string) {
    errorText.textContent = message;
    errorEl.hidden = false;
  }

  return {
    open,
    close() {
      if (dialog.open) dialog.close();
    },
    get isOpen() {
      return dialog.open;
    },
  };
}

export type VariantsDialog = ReturnType<typeof createVariantsDialog>;
