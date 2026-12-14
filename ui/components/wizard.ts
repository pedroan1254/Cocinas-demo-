import { brand } from "../../config/brand";
import { BUDGETS, COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES, type FinishOption } from "../../config/catalog";
import { DEFAULT_STANDARDS, ERGONOMICS, STANDARD_LIMITS, STANDARD_MODULE_WIDTHS } from "../../config/standards";
import { LAYOUT_TYPES, type LayoutType, type Opening, type WallId } from "../../schema/design";
import { DesignRequestSchema, type DesignRequest } from "../../schema/request";
import { h, nextId, svgIcon } from "../dom";
import { ICONS, LAYOUT_PICTOS } from "../icons";
import { numberField, paintErrors, segmented, selectField, setRadioValue, swatchGroup } from "./fields";
import { layoutPhrase } from "./labels";
import { createPlanPreview } from "./planPreview";

const WALL_OPTIONS: { value: WallId; label: string }[] = [
  { value: "A", label: "A · fondo" },
  { value: "B", label: "B · derecha" },
  { value: "C", label: "C · frente" },
  { value: "D", label: "D · izquierda" },
];

const STEPS = [
  { key: "estancia", title: "Estancia", lead: "Medidas interiores, huecos y tomas. Todo en centímetros.", paths: ["room", "standards"] },
  { key: "distribucion", title: "Distribución", lead: "Elige cómo quieres repartir los muebles.", paths: ["brief.layout"] },
  { key: "electro", title: "Electrodomésticos", lead: "Qué necesitas y cómo lo quieres integrar.", paths: ["brief.appliances"] },
  { key: "estilo", title: "Estilo", lead: "Acabados y presupuesto. Podrás cambiar los acabados después en el 3D.", paths: ["materials", "brief.budget", "brief.comments"] },
] as const;

const LAYOUT_INFO: Record<LayoutType, { name: string; text: string }> = {
  lineal: { name: "Lineal", text: "Todo en una pared. Ideal para cocinas estrechas o abiertas al salón." },
  l: { name: "En L", text: "Dos paredes contiguas. Mucha encimera y un triángulo de trabajo cómodo." },
  u: { name: "En U", text: "Tres paredes. Máximo almacenaje para cocinas medianas o grandes." },
  paralela: { name: "Paralela", text: "Dos frentes enfrentados con pasillo central. Muy eficiente." },
  isla: { name: "Con isla", text: "Frente principal más una isla central con barra para taburetes." },
  peninsula: { name: "Con península", text: "Un frente con una barra que sale hacia la estancia." },
};

/** Comprueba si la distribución cabe en la estancia (orientativo; la validación real la hace el servidor). */
export function layoutFit(layout: LayoutType, req: DesignRequest): { ok: boolean; hint: string } {
  const { length: L, width: W } = req.room;
  const d = req.standards.baseDepth;
  const aisle = ERGONOMICS.aisleMin;
  if (!Number.isFinite(L) || !Number.isFinite(W)) return { ok: true, hint: "" };
  const need = (cond: boolean, text: string) => (cond ? { ok: true, hint: "Cabe en tu cocina" } : { ok: false, hint: text });
  switch (layout) {
    case "lineal":
      return need(L >= 180, "Necesita una pared A de al menos 180 cm");
    case "l":
      return need(L >= 180 && W >= d + 120, `Necesita al menos 180 × ${d + 120} cm`);
    case "u":
      return need(L >= 2 * d + aisle + 30 && W >= d + 150, `Necesita al menos ${2 * d + aisle + 30} × ${d + 150} cm`);
    case "paralela":
      return need(W >= 2 * d + aisle, `Necesita un ancho de al menos ${2 * d + aisle} cm`);
    case "isla":
      return need(W >= d + 100 + 90 + ERGONOMICS.aisleWithStools && L >= 280, `Recomendado: ancho de ${d + 100 + 90 + ERGONOMICS.aisleWithStools} cm o más`);
    case "peninsula":
      return need(W >= d + 90 + 90 && L >= 240, `Recomendado: ancho de ${d + 180} cm o más`);
  }
}

/** Traduce los errores de Zod a mensajes breves y claros para el cliente. */
export function validateRequest(req: DesignRequest): Map<string, string> {
  const errors = new Map<string, string>();
  const result = DesignRequestSchema.safeParse(req);
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const path = issue.path.join(".");
    if (errors.has(path)) continue;
    let msg = issue.message;
    const i = issue as unknown as { code: string; origin?: string; minimum?: number; maximum?: number; input?: unknown };
    if (i.code === "invalid_type") msg = "Introduce un número.";
    else if (i.code === "too_small") msg = i.origin === "array" ? "Selecciona al menos una opción." : `Mínimo ${i.minimum} cm.`;
    else if (i.code === "too_big") msg = i.origin === "string" ? `Máximo ${i.maximum} caracteres.` : i.origin === "array" ? `Como máximo ${i.maximum}.` : `Máximo ${i.maximum} cm.`;
    errors.set(path, msg);
  }
  return errors;
}

/** Esquema de ayuda para medir: la estancia vista desde arriba, pared A al fondo. Solo trazos y colores de tema. */
const MEASURE_AID = `<svg viewBox="0 0 220 128" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <rect x="50" y="24" width="120" height="80" class="ma-floor" stroke="none"/>
  <path d="M50 24H170V104H50Z" stroke-width="4"/>
  <path d="M96 24H138" class="ma-gap" stroke-width="8"/>
  <path d="M96 24H138" stroke-width="1.5"/>
  <path d="M50 38H96M50 33V43M96 33V43" class="ma-dim"/>
  <circle cx="50" cy="24" r="3.5" class="ma-dot" stroke="none"/>
  <text x="110" y="14" text-anchor="middle" class="ma-text ma-text--ink" stroke="none">A</text>
  <text x="26" y="18" text-anchor="middle" class="ma-text ma-text--dim" stroke="none">0</text>
  <circle cx="110" cy="92" r="4" class="ma-eye"/>
  <path d="M110 84V54M105 60l5-6 5 6" class="ma-look"/>
  <text x="110" y="121" text-anchor="middle" class="ma-text ma-text--ink" stroke="none">tú</text>
</svg>`;

export interface WizardOptions {
  initial: DesignRequest;
  onChange: (req: DesignRequest) => void;
  onSubmit: (req: DesignRequest) => void;
}

export function createWizard(root: HTMLElement, opts: WizardOptions) {
  let req: DesignRequest = structuredClone(opts.initial);
  let step = 0;
  let busy = false;
  const touched = new Set<string>();
  const shownSteps = new Set<number>();
  let errors = new Map<string, string>();
  let openingSeq = req.room.openings.reduce((m, o) => Math.max(m, Number(o.id.replace(/\D/g, "")) || 0), 0);

  const preview = createPlanPreview();
  let planSummary: HTMLElement | null = null;
  let styleSummary: HTMLElement | null = null;
  let extrasHint: HTMLElement | null = null;
  const stepButtons: HTMLButtonElement[] = [];
  const panels: HTMLElement[] = [];

  /* ---------- Stepper ---------- */
  const stepper = h(
    "ol",
    { class: "stepper", role: "list" },
    ...STEPS.map((s, i) => {
      const btn = h(
        "button",
        { type: "button", class: "stepper__btn", onclick: () => go(i) },
        h("span", { class: "stepper__num", "aria-hidden": "true" }, String(i + 1)),
        h("span", { class: "stepper__label" }, h("span", { class: "sr-only" }, `Paso ${i + 1}: `), s.title),
      );
      stepButtons.push(btn);
      return h("li", { class: "stepper__item" }, btn);
    }),
  );

  /* ---------- Paso 1: Estancia ---------- */
  let openingsList = h("div", { class: "openings" });
  let drainSame = h("input", { type: "checkbox", id: nextId("c"), class: "checkbox" });
  let drainFields = h("div", { class: "field-row" });
  let addWindowBtn: HTMLButtonElement;

  function set(mutator: (r: DesignRequest) => void, path?: string) {
    mutator(req);
    if (path) touched.add(path);
    changed();
  }


  function renderOpenings() {
    openingsList.replaceChildren(
      ...req.room.openings.map((o, i) => openingRow(o, i)),
      ...(req.room.openings.length === 0 ? [h("p", { class: "muted" }, "Sin huecos. Añade al menos la puerta de entrada.")] : []),
    );
  }

  function openingRow(o: Opening, i: number) {
    const base = `room.openings.${i}`;
    const isWindow = o.kind === "window";
    const title = `${isWindow ? "Ventana" : "Puerta"} ${req.room.openings.slice(0, i + 1).filter((x) => x.kind === o.kind).length}`;
    return h(
      "div",
      { class: "opening", role: "group", "aria-label": title },
      h(
        "div",
        { class: "opening__head" },
        h("span", { class: `opening__badge opening__badge--${o.kind}` }, title),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost btn--sm opening__remove",
            onclick: () => {
              req.room.openings.splice(i, 1);
              renderOpenings();
              changed();
              (openingsList.querySelector("button") ?? addWindowBtn).focus();
            },
          },
          svgIcon(ICONS.trash),
          h("span", {}, "Quitar"),
          h("span", { class: "sr-only" }, ` ${title}`),
        ),
      ),
      h(
        "div",
        { class: "field-row field-row--opening" },
        selectField({
          label: "Pared",
          path: `${base}.wall`,
          value: o.wall,
          options: WALL_OPTIONS,
          compact: true,
          onChange: (v) => set((r) => (r.room.openings[i]!.wall = v), `${base}.wall`),
        }),
        numberField({ label: "Desde la esquina", path: `${base}.offset`, value: o.offset, min: 0, compact: true, onInput: (v) => set((r) => (r.room.openings[i]!.offset = v), `${base}.offset`) }),
        numberField({ label: "Ancho", path: `${base}.width`, value: o.width, min: 30, max: 400, compact: true, onInput: (v) => set((r) => (r.room.openings[i]!.width = v), `${base}.width`) }),
        numberField({ label: "Alto", path: `${base}.height`, value: o.height, min: 30, max: 300, compact: true, onInput: (v) => set((r) => (r.room.openings[i]!.height = v), `${base}.height`) }),
        isWindow
          ? numberField({ label: "Altura al suelo", path: `${base}.sill`, value: o.sill, min: 0, max: 250, compact: true, onInput: (v) => set((r) => (r.room.openings[i]!.sill = v), `${base}.sill`) })
          : null,
      ),
    );
  }

  function addOpening(kind: Opening["kind"]) {
    if (req.room.openings.length >= 12) return;
    openingSeq += 1;
    const wall: WallId = kind === "door" ? "C" : "A";
    const o: Opening =
      kind === "door"
        ? { id: `hueco-${openingSeq}`, wall, kind, offset: 40, width: 80, height: 210, sill: 0 }
        : { id: `hueco-${openingSeq}`, wall, kind, offset: 100, width: 100, height: 110, sill: 105 };
    req.room.openings.push(o);
    renderOpenings();
    changed();
    openingsList.querySelectorAll<HTMLSelectElement>("select")[req.room.openings.length - 1]?.focus();
  }



  function utilityFields(key: "water" | "drain" | "extraction", label: string) {
    const u = req.room.utilities[key];
    return [
      selectField({ label: `${label}: pared`, path: `room.utilities.${key}.wall`, value: u.wall, options: WALL_OPTIONS, compact: true, onChange: (v) => set((r) => (r.room.utilities[key].wall = v), `room.utilities.${key}.wall`) }),
      numberField({ label: `${label}: desde la esquina`, path: `room.utilities.${key}.offset`, value: u.offset, min: 0, compact: true, onInput: (v) => set((r) => (r.room.utilities[key].offset = v), `room.utilities.${key}.offset`) }),
    ];
  }

  function syncDrain() {
    if (!drainSame.checked) return;
    const w = req.room.utilities.water;
    const len = w.wall === "A" || w.wall === "C" ? req.room.length : req.room.width;
    req.room.utilities.drain = { wall: w.wall, offset: Number.isFinite(w.offset) ? Math.min(Math.max(0, len || 0), w.offset + 5) : w.offset };
  }

  function renderDrain() {
    drainFields.hidden = drainSame.checked;
    drainFields.replaceChildren(...(drainSame.checked ? [] : utilityFields("drain", "Desagüe")));
  }




  function panel1() {
    openingsList = h("div", { class: "openings" });
    drainSame = h("input", { type: "checkbox", id: nextId("c"), class: "checkbox" });
    drainFields = h("div", { class: "field-row" });
    const roomFields = h(
      "fieldset",
      { class: "group" },
      h("legend", { class: "group__title" }, "Medidas interiores"),
      h(
        "div",
        { class: "field-row field-row--3" },
        numberField({ label: "Largo (pared A)", path: "room.length", value: req.room.length, min: 150, max: 1500, hint: "De esquina a esquina", onInput: (v) => set((r) => (r.room.length = v), "room.length") }),
        numberField({ label: "Ancho (pared B)", path: "room.width", value: req.room.width, min: 150, max: 1500, hint: "Pared perpendicular", onInput: (v) => set((r) => (r.room.width = v), "room.width") }),
        numberField({ label: "Alto del techo", path: "room.height", value: req.room.height, min: 220, max: 400, hint: "Suelo a techo", onInput: (v) => set((r) => (r.room.height = v), "room.height") }),
      ),
    );
    addWindowBtn = h("button", { type: "button", class: "btn btn--ghost btn--sm", onclick: () => addOpening("window") }, svgIcon(ICONS.plus), "Añadir ventana");
    const addDoorBtn = h("button", { type: "button", class: "btn btn--ghost btn--sm", onclick: () => addOpening("door") }, svgIcon(ICONS.plus), "Añadir puerta");
    const openingsGroup = h(
      "fieldset",
      { class: "group" },
      h("legend", { class: "group__title" }, "Puertas y ventanas"),
      h(
        "div",
        { class: "measure-aid" },
        svgIcon(MEASURE_AID, "measure-aid__svg"),
        h(
          "p",
          { class: "group__hint" },
          "Mide cada hueco desde la esquina izquierda de su pared, mirándola desde dentro de la cocina.",
        ),
      ),
      openingsList,
      h("div", { class: "group__actions" }, addWindowBtn, addDoorBtn),
    );
    {
      const { water, drain } = req.room.utilities;
      drainSame.checked = water.wall === drain.wall && Math.abs(water.offset - drain.offset) <= 10;
      drainSame.addEventListener("change", () => {
        renderDrain();
        changed();
      });
    }
    const utilitiesGroup = h(
      "fieldset",
      { class: "group" },
      h("legend", { class: "group__title" }, "Tomas de agua y humos"),
      h("div", { class: "field-row" }, ...utilityFields("water", "Agua")),
      h("label", { class: "check", for: drainSame.id }, drainSame, h("span", {}, "El desagüe está junto a la toma de agua")),
      drainFields,
      h("div", { class: "field-row" }, ...utilityFields("extraction", "Salida de humos")),
    );
    const widthsBox = h(
      "fieldset",
      { class: "chips", "data-path": "standards.moduleWidths" },
      h("legend", { class: "field__label" }, "Anchos de módulo disponibles"),
      h(
        "div",
        { class: "chips__list" },
        ...STANDARD_MODULE_WIDTHS.map((w) => {
          const input = h("input", { type: "checkbox", value: String(w), checked: req.standards.moduleWidths.includes(w), class: "chip__input" });
          input.addEventListener("change", () =>
            set((r) => {
              const widths = new Set(r.standards.moduleWidths);
              if (input.checked) widths.add(w);
              else widths.delete(w);
              r.standards.moduleWidths = [...widths].sort((a, b) => a - b);
            }, "standards.moduleWidths"),
          );
          return h("label", { class: "chip" }, input, h("span", {}, `${w} cm`));
        }),
      ),
      h("p", { class: "field__error", "aria-live": "polite" }),
    );
    widthsBox.classList.add("field");
    const std = req.standards;
    const lim = STANDARD_LIMITS;
    const standardsGroup = h(
      "details",
      { class: "group group--details" },
      h("summary", { class: "group__title" }, "Medidas estándar de fabricación", h("span", { class: "group__summary-hint" }, "Opcional · ya vienen con valores habituales")),
      h(
        "div",
        { class: "field-row field-row--3" },
        numberField({ label: "Fondo de muebles bajos", path: "standards.baseDepth", value: std.baseDepth, min: lim.baseDepth.min, max: lim.baseDepth.max, onInput: (v) => set((r) => (r.standards.baseDepth = v), "standards.baseDepth") }),
        numberField({ label: "Altura de encimera", path: "standards.worktopHeight", value: std.worktopHeight, min: lim.worktopHeight.min, max: lim.worktopHeight.max, onInput: (v) => set((r) => (r.standards.worktopHeight = v), "standards.worktopHeight") }),
        numberField({ label: "Fondo de muebles altos", path: "standards.upperDepth", value: std.upperDepth, min: lim.upperDepth.min, max: lim.upperDepth.max, onInput: (v) => set((r) => (r.standards.upperDepth = v), "standards.upperDepth") }),
        numberField({ label: "Altura de muebles altos", path: "standards.upperHeight", value: std.upperHeight, min: lim.upperHeight.min, max: lim.upperHeight.max, onInput: (v) => set((r) => (r.standards.upperHeight = v), "standards.upperHeight") }),
        numberField({ label: "Hueco encimera–altos", path: "standards.upperClearance", value: std.upperClearance, min: lim.upperClearance.min, max: lim.upperClearance.max, onInput: (v) => set((r) => (r.standards.upperClearance = v), "standards.upperClearance") }),
        numberField({ label: "Zócalo", path: "standards.plinthHeight", value: std.plinthHeight, min: 5, max: 20, onInput: (v) => set((r) => (r.standards.plinthHeight = v), "standards.plinthHeight") }),
        numberField({ label: "Relleno mínimo", path: "standards.fillerMin", value: std.fillerMin, min: 0, max: 10, onInput: (v) => set((r) => (r.standards.fillerMin = v), "standards.fillerMin") }),
        numberField({ label: "Relleno máximo", path: "standards.fillerMax", value: std.fillerMax, min: 2, max: 15, onInput: (v) => set((r) => (r.standards.fillerMax = v), "standards.fillerMax") }),
      ),
      widthsBox,
      h(
        "button",
        {
          type: "button",
          class: "btn btn--ghost btn--sm",
          onclick: () => {
            req.standards = { ...DEFAULT_STANDARDS, moduleWidths: [...DEFAULT_STANDARDS.moduleWidths] };
            rebuildPanels();
            changed();
          },
        },
        svgIcon(ICONS.refresh),
        "Restablecer valores habituales",
      ),
    );

    renderOpenings();
    renderDrain();
    planSummary = h("span", { class: "plan-fold__sum" });
    const planFold = h("details", { class: "plan-fold" }, h("summary", {}, h("span", { class: "plan-fold__title" }, "Tu plano"), planSummary), preview.element);
    // Abierto en tablet y escritorio; en móvil, plegado con un resumen compacto.
    planFold.open = window.matchMedia("(min-width: 768px)").matches;
    return h(
      "div",
      { class: "step-grid" },
      h("aside", { class: "step-grid__aside", "aria-label": "Plano de tu cocina" }, planFold),
      h("div", { class: "step-grid__main" }, roomFields, openingsGroup, utilitiesGroup, standardsGroup),
    );
  }

  /* ---------- Paso 2: Distribución ---------- */
  const layoutHints = new Map<LayoutType, HTMLElement>();
  function panel2() {
    const name = nextId("layout");
    return h(
      "fieldset",
      { class: "layout-cards", "data-path": "brief.layout" },
      h("legend", { class: "sr-only" }, "Tipo de distribución"),
      ...LAYOUT_TYPES.map((t) => {
        const input = h("input", { type: "radio", name, value: t, checked: req.brief.layout === t, class: "layout-card__input" });
        input.addEventListener("change", () => input.checked && set((r) => (r.brief.layout = t), "brief.layout"));
        const hint = h("span", { class: "layout-card__fit" });
        layoutHints.set(t, hint);
        return h(
          "label",
          { class: "layout-card" },
          input,
          svgIcon(LAYOUT_PICTOS[t]!, "layout-card__picto"),
          h("span", { class: "layout-card__name" }, LAYOUT_INFO[t].name),
          h("span", { class: "layout-card__text" }, LAYOUT_INFO[t].text),
          hint,
        );
      }),
    );
  }

  function updateLayoutHints() {
    for (const [t, el] of layoutHints) {
      const fit = layoutFit(t, req);
      el.textContent = fit.hint;
      el.classList.toggle("is-warning", !fit.ok);
    }
  }

  /* ---------- Paso 3: Electrodomésticos ---------- */
  function panel3() {
    const a = req.brief.appliances;
    const p = "brief.appliances";
    return h(
      "div",
      { class: "appliances" },
      segmented({ legend: "Frigorífico", name: "fridge", path: `${p}.fridge`, value: a.fridge, options: [{ value: "integrated", label: "Integrado", hint: "Panelado como un mueble" }, { value: "freestanding", label: "Libre instalación", hint: "Fondo aprox. 68 cm" }], onChange: (v) => set((r) => (r.brief.appliances.fridge = v)) }),
      segmented({ legend: "Horno", name: "oven", path: `${p}.oven`, value: a.oven, options: [{ value: "under-counter", label: "Bajo encimera" }, { value: "column", label: "En columna", hint: "A la altura de la vista" }], onChange: (v) => set((r) => (r.brief.appliances.oven = v)) }),
      segmented({ legend: "Placa", name: "hob", path: `${p}.hob`, value: a.hob, options: [{ value: "induction", label: "Inducción" }, { value: "gas", label: "Gas" }], onChange: (v) => set((r) => (r.brief.appliances.hob = v)) }),
      segmented({ legend: "Campana extractora", name: "hood", path: `${p}.hood`, value: a.hood ? "si" : "no", options: [{ value: "si", label: "Sí" }, { value: "no", label: "No" }], onChange: (v) => set((r) => (r.brief.appliances.hood = v === "si")) }),
      segmented({ legend: "Lavavajillas", name: "dw", path: `${p}.dishwasher`, value: a.dishwasher ? "si" : "no", options: [{ value: "si", label: "Sí", hint: "Integrado, junto al fregadero" }, { value: "no", label: "No" }], onChange: (v) => set((r) => (r.brief.appliances.dishwasher = v === "si")) }),
      segmented({ legend: "Microondas", name: "mw", path: `${p}.microwave`, value: a.microwave, options: [{ value: "none", label: "No" }, { value: "column", label: "En columna" }, { value: "upper", label: "En mueble alto" }], onChange: (v) => set((r) => (r.brief.appliances.microwave = v)) }),
      segmented({ legend: "Fregadero", name: "sink", path: `${p}.sink`, value: a.sink, options: [{ value: "single", label: "Un seno" }, { value: "double", label: "Dos senos" }], onChange: (v) => set((r) => (r.brief.appliances.sink = v)) }),
    );
  }

  /* ---------- Paso 4: Estilo ---------- */
  let handleGroup: HTMLFieldSetElement;
  let handleNote: HTMLElement;
  function syncHandle() {
    const gola = req.materials.doorStyle === "gola";
    if (gola) req.materials.handle = "sin-tirador";
    setRadioValue(handleGroup, req.materials.handle);
    handleGroup.disabled = gola;
    handleNote.hidden = !gola;
    updateStyleSummary();
  }

  const labelOf = (list: readonly { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? "";
  const miniSwatch = (o: FinishOption | undefined) => {
    const chip = h("span", { class: `swatch__chip swatch__chip--${o?.texture ?? "plain"} swatch__chip--mini`, "aria-hidden": "true" });
    chip.style.setProperty("--sw1", o?.color ?? "transparent");
    chip.style.setProperty("--sw2", o?.color2 ?? o?.color ?? "transparent");
    return chip;
  };
  /** Resumen vivo de lo elegido, junto al título del paso 4. */
  function updateStyleSummary() {
    const m = req.materials;
    if (styleSummary) {
      const front = FRONT_FINISHES.find((f) => f.id === m.front);
      const top = COUNTERTOPS.find((f) => f.id === m.countertop);
      styleSummary.replaceChildren(
        h("span", { class: "style-summary__item" }, miniSwatch(front), h("span", {}, front?.label ?? "")),
        h("span", { class: "style-summary__item" }, miniSwatch(top), h("span", {}, top?.label ?? "")),
      );
    }
    if (extrasHint) {
      const handle = m.doorStyle === "gola" ? "sin tirador" : labelOf(HANDLES, m.handle).toLowerCase();
      extrasHint.textContent = `Puerta ${labelOf(DOOR_STYLES, m.doorStyle).toLowerCase()} · ${handle} · suelo ${labelOf(FLOORS, m.floor).toLowerCase()} · azulejo ${labelOf(TILES, m.tile).toLowerCase()}`;
    }
  }

  function panel4() {
    const m = req.materials;
    const counterId = nextId("t");
    handleNote = h("p", { class: "field__hint" }, "Con perfil gola las puertas se abren desde el perfil, sin tirador.");
    const handleName = nextId("handle");
    handleGroup = h(
      "fieldset",
      { class: "segmented segmented--wrap", "data-path": "materials.handle" },
      h("legend", { class: "field__label" }, "Tirador"),
      h(
        "div",
        { class: "segmented__options" },
        ...HANDLES.map((opt) => {
          const input = h("input", { type: "radio", name: handleName, value: opt.id, checked: opt.id === m.handle, class: "segmented__input" });
          input.addEventListener("change", () => input.checked && set((r) => (r.materials.handle = opt.id)));
          return h("label", { class: "segmented__option" }, input, h("span", { class: "segmented__text" }, opt.label));
        }),
      ),
    );
    const comments = h("textarea", {
      id: counterId,
      class: "input input--textarea",
      rows: 3,
      maxlength: 400,
      "data-path": "brief.comments",
      placeholder: "Ej.: cocinamos mucho, necesitamos una despensa y nos gustaría una barra para desayunar.",
      "aria-describedby": `${counterId}-count ${counterId}-error`,
    }) as HTMLTextAreaElement;
    comments.value = req.brief.comments;
    const count = h("p", { class: "field__hint field__count", id: `${counterId}-count` });
    const updateCount = () => (count.textContent = `${comments.value.length} / 400 caracteres`);
    updateCount();
    comments.addEventListener("input", () => {
      updateCount();
      set((r) => (r.brief.comments = comments.value), "brief.comments");
    });

    styleSummary = h("p", { class: "style-summary", role: "group", "aria-label": "Acabados elegidos" });
    extrasHint = h("span", { class: "group__summary-hint" });
    const el = h(
      "div",
      { class: "style-stack" },
      h(
        "div",
        { class: "style-grid" },
        swatchGroup({ legend: "Color de los frentes", name: "front", path: "materials.front", value: m.front, options: FRONT_FINISHES, onChange: (v) => set((r) => (r.materials.front = v)) }),
        swatchGroup({ legend: "Encimera", name: "counter", path: "materials.countertop", value: m.countertop, options: COUNTERTOPS, onChange: (v) => set((r) => (r.materials.countertop = v)) }),
        selectField({
          label: "Presupuesto orientativo",
          path: "brief.budget",
          value: req.brief.budget,
          options: BUDGETS.map((b) => ({ value: b.id, label: b.label })),
          onChange: (v) => set((r) => (r.brief.budget = v)),
        }),
      ),
      h(
        "details",
        { class: "group group--details" },
        h("summary", { class: "group__title" }, "Más acabados (opcional)", extrasHint),
        h(
          "div",
          { class: "style-grid" },
          segmented({
            legend: "Tipo de puerta",
            name: "door",
            path: "materials.doorStyle",
            value: m.doorStyle,
            options: DOOR_STYLES.map((d) => ({ value: d.id, label: d.label, hint: d.description })),
            onChange: (v) =>
              set((r) => {
                r.materials.doorStyle = v;
                if (v !== "gola" && r.materials.handle === "sin-tirador") r.materials.handle = "barra-negra";
                queueMicrotask(syncHandle);
              }),
          }),
          h("div", { class: "field" }, handleGroup, handleNote),
          swatchGroup({ legend: "Suelo", name: "floor", path: "materials.floor", value: m.floor, options: FLOORS, onChange: (v) => set((r) => (r.materials.floor = v)) }),
          swatchGroup({ legend: "Frente de azulejo", name: "tile", path: "materials.tile", value: m.tile, options: TILES, onChange: (v) => set((r) => (r.materials.tile = v)) }),
          h(
            "div",
            { class: "field field--wide" },
            h("label", { class: "field__label", for: counterId }, `Algo más que deba saber ${brand.assistant.name}`, h("span", { class: "field__optional" }, " (opcional)")),
            comments,
            count,
            h("p", { class: "field__error", id: `${counterId}-error`, "aria-live": "polite" }),
          ),
        ),
      ),
    );
    updateStyleSummary();
    queueMicrotask(syncHandle);
    return el;
  }

  /* ---------- Estructura ---------- */
  const panelHost = h("div", { class: "wizard__panels" });
  const backBtn = h("button", { type: "button", class: "btn btn--ghost", onclick: () => go(step - 1) }, svgIcon(ICONS.arrowLeft), "Atrás");
  const nextBtn = h("button", { type: "button", class: "btn btn--primary", onclick: () => next() }, "Siguiente", svgIcon(ICONS.arrowRight));
  const submitBtn = h("button", { type: "submit", class: "btn btn--primary btn--lg btn--nova" }, svgIcon(ICONS.sparkle), `Diseñar con ${brand.assistant.name}`);
  const summary = h("p", { class: "wizard__summary", "aria-live": "polite" });
  const form = h(
    "form",
    { class: "wizard__form", novalidate: true, "aria-labelledby": "designer-title" },
    panelHost,
    h("div", { class: "wizard__footer" }, backBtn, summary, nextBtn, submitBtn),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submit();
  });

  function buildPanels() {
    const builders = [panel1, panel2, panel3, panel4];
    panels.length = 0;
    layoutHints.clear();
    STEPS.forEach((s, i) => {
      const headingId = nextId("step");
      const body = builders[i]!();
      panels.push(
        h(
          "section",
          { class: "wizard__panel", "aria-labelledby": headingId, hidden: i !== step, "data-step": s.key },
          h(
            "header",
            { class: "wizard__panel-head" },
            h(
              "div",
              { class: "wizard__titlebar" },
              h("h3", { id: headingId, class: "wizard__panel-title", tabindex: -1 }, s.title),
              h("span", { class: "wizard__count", "aria-hidden": "true" }, `${i + 1}/${STEPS.length}`),
              i === 3 ? styleSummary : null,
            ),
            h("p", { class: "wizard__panel-lead" }, s.lead),
          ),
          body,
        ),
      );
    });
    panelHost.replaceChildren(...panels);
  }

  function rebuildPanels() {
    buildPanels();
    changed(false);
  }

  root.replaceChildren(stepper, form);
  buildPanels();

  /* ---------- Lógica ---------- */
  const stepOf = (path: string) => STEPS.findIndex((s) => s.paths.some((p) => path === p || path.startsWith(`${p}.`)));

  function changed(notify = true) {
    syncDrain();
    errors = validateRequest(req);
    paintErrors(root, errors, (p) => touched.has(p) || shownSteps.has(stepOf(p)));
    preview.update(req);
    updateLayoutHints();
    updateStepper();
    updateStyleSummary();
    if (planSummary) {
      const wins = req.room.openings.filter((o) => o.kind === "window").length;
      const doors = req.room.openings.length - wins;
      const dims = Number.isFinite(req.room.length) && Number.isFinite(req.room.width) ? `${Math.round(req.room.length)} × ${Math.round(req.room.width)} cm` : "Sin medidas";
      planSummary.textContent = `${dims} · ${wins} ${wins === 1 ? "ventana" : "ventanas"} · ${doors} ${doors === 1 ? "puerta" : "puertas"}`;
    }
    const L = req.room.length;
    const W = req.room.width;
    summary.textContent =
      Number.isFinite(L) && Number.isFinite(W)
        ? `${Math.round(L)} × ${Math.round(W)} cm · distribución ${layoutPhrase(req.brief.layout)}`
        : "";
    if (notify) opts.onChange(structuredClone(req));
  }

  function stepErrors(i: number) {
    return [...errors.keys()].filter((p) => stepOf(p) === i);
  }

  function updateStepper() {
    stepButtons.forEach((b, i) => {
      if (i === step) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
      const bad = shownSteps.has(i) && stepErrors(i).length > 0;
      b.classList.toggle("has-error", bad);
      b.classList.toggle("is-done", i < step && !bad);
    });
    backBtn.hidden = step === 0;
    nextBtn.hidden = step === STEPS.length - 1;
    submitBtn.hidden = step !== STEPS.length - 1;
    submitBtn.disabled = busy;
  }

  function go(i: number, focus = true) {
    if (i < 0 || i >= STEPS.length) return;
    // Antes de cambiar de panel, coloca el inicio del asistente en pantalla (salto instantáneo, sin animación):
    // así el cambio de altura entre pasos ocurre fuera de la vista y no mueve contenido visible.
    if (focus) {
      const headerH = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 64;
      const top = root.getBoundingClientRect().top;
      if (top < headerH) window.scrollTo({ top: window.scrollY + top - headerH - 8, behavior: "instant" });
    }
    step = i;
    panels.forEach((p, k) => (p.hidden = k !== i));
    updateStepper();
    if (focus) panels[i]!.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
  }

  function focusFirstError(i: number) {
    const path = stepErrors(i)[0];
    if (!path) return;
    const el = panels[i]!.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
    const target = el instanceof HTMLFieldSetElement ? el.querySelector<HTMLElement>("input") : el;
    if (!target) return;
    const details = target.closest("details");
    if (details) details.open = true;
    target.focus();
  }

  function next() {
    shownSteps.add(step);
    changed(false);
    if (stepErrors(step).length) {
      focusFirstError(step);
      return;
    }
    go(step + 1);
  }

  function submit() {
    if (busy) return;
    STEPS.forEach((_, i) => shownSteps.add(i));
    changed(false);
    const bad = STEPS.findIndex((_, i) => stepErrors(i).length > 0);
    if (bad >= 0) {
      go(bad, false);
      focusFirstError(bad);
      return;
    }
    opts.onSubmit(structuredClone(req));
  }

  changed(false);

  return {
    setBusy(b: boolean) {
      busy = b;
      submitBtn.disabled = b;
      submitBtn.setAttribute("aria-busy", String(b));
    },
    /** Errores devueltos por el servidor (p. ej. un hueco fuera de la pared). */
    showServerErrors(fields: { path: string; message: string }[]) {
      for (const f of fields) {
        errors.set(f.path, f.message);
        touched.add(f.path);
      }
      paintErrors(root, errors, (p) => touched.has(p));
      const first = fields.map((f) => stepOf(f.path)).find((i) => i >= 0);
      if (first != null) {
        go(first, false);
        focusFirstError(first);
      }
    },
    getRequest: () => structuredClone(req),
    setRequest(r: DesignRequest) {
      req = structuredClone(r);
      buildPanels();
      changed(false);
    },
    goToStep: (i: number) => go(i),
  };
}

export type Wizard = ReturnType<typeof createWizard>;
