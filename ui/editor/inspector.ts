import { isTall, type BaseModuleType, type KitchenDesign, type UpperType } from "../../schema/design";
import { formatCm, h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { MODULE_NAMES, UPPER_NAMES, describeElement } from "./names";
import { allowedTypes, allowedWidths, coreOf, isError, locate, setModuleWidth, upperWidths, uppersOver, setUpperWidth } from "./operations";

export type UpperChoice = "none" | UpperType;

export interface InspectorActions {
  setType: (id: string, type: BaseModuleType) => void;
  setWidth: (id: string, width: number) => void;
  move: (id: string, delta: -1 | 1) => void;
  add: (id: string, side: "left" | "right") => void;
  remove: (id: string) => void;
  /** Alto sobre un módulo: quitar, añadir o cambiar de tipo. */
  chooseUpper: (moduleId: string, choice: UpperChoice) => void;
  setUpperType: (id: string, type: UpperType) => void;
  setUpperWidth: (id: string, width: number) => void;
  removeUpper: (id: string) => void;
  close: () => void;
}

const NOTE = "Los cambios manuales son instantáneos y no consumen ajustes de Nova.";
const UPPER_CHOICES: UpperType[] = ["wall-doors", "wall-open", "wall-microwave"];

/** Inspector del elemento seleccionado. Se reconstruye en cada cambio; el aviso en vivo es permanente. */
export function createInspector(actions: InspectorActions) {
  const msgId = nextId("ed-msg");
  const msg = h("p", { class: "ed-insp__msg", id: msgId, role: "status", "aria-live": "polite", "aria-atomic": "true" });
  const body = h("div", { class: "ed-insp__content" });
  const el = h("section", { class: "ed-insp", "aria-label": "Inspector del mueble seleccionado" }, body, h("p", { class: "ed-insp__note" }, NOTE));
  let locked = false;
  let collapsed = false;
  let last: { design: KitchenDesign; id: string | null } = { design: null as unknown as KitchenDesign, id: null };

  const btn = (label: string, onclick: () => void, o: { cls?: string; pressed?: boolean; key?: string; disabled?: boolean; aria?: string; title?: string } = {}) =>
    h(
      "button",
      {
        type: "button",
        class: `ed-btn${o.cls ? ` ${o.cls}` : ""}`,
        "aria-pressed": o.pressed === undefined ? undefined : String(o.pressed),
        "aria-label": o.aria,
        "data-ed-key": o.key,
        title: o.title,
        disabled: o.disabled || undefined,
        onclick,
      },
      label,
    );

  function field(label: string, control: Node, cls = "") {
    return h("div", { class: `ed-field ${cls}` }, h("p", { class: "ed-field__label" }, label), control);
  }

  function renderEmpty() {
    body.replaceChildren(
      msg,
      h(
        "div",
        { class: "ed-insp__empty" },
        svgIcon(ICONS.pointer, "icon ed-insp__empty-icon"),
        h("div", {}, h("p", { class: "ed-insp__title" }, "Editor de muebles"), h("p", { class: "ed-insp__hint" }, "Toca un mueble de la planta o de la vista 3D para editarlo.")),
      ),
    );
  }

  function header(kicker: string, title: string) {
    return h(
      "div",
      { class: "ed-insp__head" },
      h("div", {}, h("h3", { class: "ed-insp__title" }, title), h("p", { class: "ed-insp__kicker" }, kicker)),
      h(
        "div",
        { class: "ed-insp__tools" },
        h(
          "button",
          {
            type: "button",
            class: "ed-close ed-fold",
            "aria-expanded": String(!collapsed),
            "aria-label": collapsed ? "Mostrar los ajustes" : "Ocultar los ajustes",
            title: collapsed ? "Mostrar los ajustes" : "Ocultar los ajustes",
            onclick: () => {
              collapsed = !collapsed;
              render(last.design, last.id);
              (el.querySelector(".ed-fold") as HTMLElement | null)?.focus({ preventScroll: true });
            },
          },
          svgIcon(ICONS.chevron),
        ),
        h("button", { type: "button", class: "ed-close", "aria-label": "Soltar la selección", title: "Soltar (Esc)", onclick: () => actions.close() }, svgIcon(ICONS.close)),
      ),
    );
  }

  function widthGroup(label: string, widths: number[], current: number, preview: (w: number) => boolean, pick: (w: number) => void) {
    const group = h("div", { class: "ed-widths", role: "group", "aria-label": label });
    for (const w of widths) {
      const fits = Math.abs(w - current) < 0.5 || preview(w);
      group.append(
        h(
          "button",
          {
            type: "button",
            class: `ed-width${fits ? "" : " is-nofit"}`,
            "aria-pressed": String(Math.abs(w - current) < 0.5),
            "data-ed-key": `w-${w}`,
            "aria-label": `${w} centímetros${fits ? "" : ", no cabe en el tramo"}`,
            onclick: () => pick(w),
          },
          String(w),
          h("span", { class: "ed-width__unit", "aria-hidden": "true" }, " cm"),
        ),
      );
    }
    return group;
  }

  function renderModule(d: KitchenDesign, id: string) {
    const loc = locate(d, id);
    const info = describeElement(d, id);
    if (!loc || loc.kind !== "module" || !info) return renderEmpty();
    const m = loc.module;
    const modules = loc.container === "island" ? d.island!.modules : d.runs[loc.runIndex]!.modules;
    const core = coreOf(modules);
    const pos = core.findIndex((x) => x.id === id);

    const typeId = nextId("ed-type");
    const select = h("select", { id: typeId, class: "ed-select", "data-ed-key": "type", onchange: () => actions.setType(id, select.value as BaseModuleType) });
    for (const t of allowedTypes(d, id)) select.append(h("option", { value: t, selected: t === m.type || undefined }, MODULE_NAMES[t]));
    select.value = m.type;

    const widths = widthGroup(
      `Ancho de ${MODULE_NAMES[m.type].toLowerCase()}`,
      allowedWidths(d, m.type),
      m.width,
      (w) => !isError(setModuleWidth(d, id, w)),
      (w) => actions.setWidth(id, w),
    );

    const position = h(
      "div",
      { class: "ed-row" },
      btn("◀ Mover", () => actions.move(id, -1), { key: "move-prev", disabled: pos <= 0, aria: "Mover antes en el tramo", title: "Mover a la izquierda (Mayús + ←)" }),
      btn("Mover ▶", () => actions.move(id, 1), { key: "move-next", disabled: pos < 0 || pos >= core.length - 1, aria: "Mover después en el tramo", title: "Mover a la derecha (Mayús + →)" }),
    );
    const edit = h(
      "div",
      { class: "ed-row" },
      btn("+ Izquierda", () => actions.add(id, "left"), { key: "add-left", aria: "Añadir un módulo a la izquierda" }),
      btn("+ Derecha", () => actions.add(id, "right"), { key: "add-right", aria: "Añadir un módulo a la derecha" }),
      btn("Eliminar", () => actions.remove(id), { key: "remove", cls: "ed-btn--danger", aria: "Eliminar este módulo", title: "Eliminar (Supr)" }),
    );

    const fields: Node[] = [
      h("div", { class: "ed-field" }, h("label", { class: "ed-field__label", for: typeId }, "Tipo"), select),
      field("Ancho", widths, "ed-field--width"),
      field("Posición", position),
      field("Módulos", edit),
    ];

    if (loc.container === "run") fields.push(upperField(d, id, loc.module.type));
    body.replaceChildren(header(`${info.where[0]!.toUpperCase()}${info.where.slice(1)} · ${formatCm(m.width)}`, MODULE_NAMES[m.type]), msg, h("div", { class: "ed-grid" }, ...fields));
  }

  function upperField(d: KitchenDesign, moduleId: string, type: BaseModuleType) {
    if (isTall(type)) return field("Alto encima", h("p", { class: "ed-hint" }, "Las columnas llegan hasta el techo."));
    const over = uppersOver(d, moduleId)[0];
    const isHob = type === "hob" || type === "hob-oven";
    const choices: { value: UpperChoice; label: string }[] = isHob
      ? [
          { value: "none", label: "Sin alto" },
          { value: "hood", label: "Campana" },
        ]
      : [{ value: "none", label: "Sin alto" }, ...UPPER_CHOICES.map((t) => ({ value: t as UpperChoice, label: t === "wall-doors" ? "Puertas" : t === "wall-open" ? "Abierto" : "Microondas" }))];
    const current: UpperChoice = over ? over.type : "none";
    const group = h("div", { class: "ed-seg", role: "group", "aria-label": "Alto encima" });
    for (const c of choices) {
      group.append(h("button", { type: "button", class: "ed-seg__btn", "aria-pressed": String(current === c.value), "data-ed-key": `up-${c.value}`, onclick: () => actions.chooseUpper(moduleId, c.value) }, c.label));
    }
    return field("Alto encima", group, "ed-field--upper");
  }

  function renderUpper(d: KitchenDesign, id: string) {
    const loc = locate(d, id);
    const info = describeElement(d, id);
    if (!loc || loc.kind !== "upper" || !info) return renderEmpty();
    const u = loc.upper;
    const typeId = nextId("ed-utype");
    let typeControl: Node;
    if (u.type === "hood") {
      typeControl = h("p", { class: "ed-hint ed-hint--field" }, "Campana: va centrada sobre la placa.");
    } else {
      const select = h("select", { id: typeId, class: "ed-select", "data-ed-key": "type", onchange: () => actions.setUpperType(id, select.value as UpperType) });
      for (const t of UPPER_CHOICES) select.append(h("option", { value: t, selected: t === u.type || undefined }, UPPER_NAMES[t]));
      select.value = u.type;
      typeControl = select;
    }
    const widthList = u.type === "hood" ? upperWidths(d).filter((w) => w >= 60) : upperWidths(d);
    const widths = widthGroup(
      `Ancho de ${UPPER_NAMES[u.type].toLowerCase()}`,
      widthList,
      u.width,
      (w) => !isError(setUpperWidth(d, id, w)),
      (w) => actions.setUpperWidth(id, w),
    );
    const fields = [
      h("div", { class: "ed-field" }, h("label", { class: "ed-field__label", for: typeId }, "Tipo"), typeControl),
      field("Ancho", widths, "ed-field--width"),
      field("Mueble alto", h("div", { class: "ed-row" }, btn("Eliminar", () => actions.removeUpper(id), { key: "remove", cls: "ed-btn--danger", aria: "Eliminar este mueble alto", title: "Eliminar (Supr)" }))),
    ];
    body.replaceChildren(header(`${info.where[0]!.toUpperCase()}${info.where.slice(1)} · ${formatCm(u.width)}`, UPPER_NAMES[u.type]), msg, h("div", { class: "ed-grid" }, ...fields));
  }

  function render(d: KitchenDesign, id: string | null) {
    last = { design: d, id };
    const focusKey = (document.activeElement as HTMLElement | null)?.closest?.("[data-ed-key]")?.getAttribute("data-ed-key");
    const hadFocus = el.contains(document.activeElement);
    if (!id) renderEmpty();
    else if (d.uppers.some((u) => u.id === id)) renderUpper(d, id);
    else renderModule(d, id);
    applyLock();
    if (hadFocus && focusKey) {
      const again = body.querySelector<HTMLElement>(`[data-ed-key="${focusKey}"]`);
      if (again && !(again as HTMLButtonElement).disabled) again.focus({ preventScroll: true });
      else body.querySelector<HTMLElement>("button:not([disabled]), select")?.focus({ preventScroll: true });
    }
  }

  function applyLock() {
    for (const c of body.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button.ed-btn, button.ed-width, button.ed-seg__btn, select")) {
      if (locked) c.setAttribute("aria-disabled", "true");
      else c.removeAttribute("aria-disabled");
    }
    el.classList.toggle("is-locked", locked);
    el.classList.toggle("is-collapsed", collapsed);
  }

  return {
    el,
    render,
    /** Aviso en vivo bajo el inspector («No cabe: faltan 15 cm…»). Una cadena vacía lo borra. */
    message(text: string, kind: "error" | "info" = "info") {
      msg.textContent = text;
      msg.classList.toggle("is-error", kind === "error" && text !== "");
    },
    setLocked(value: boolean) {
      locked = value;
      applyLock();
    },
    get locked() {
      return locked;
    },
    refresh() {
      if (last.design) render(last.design, last.id);
    },
  };
}

export type Inspector = ReturnType<typeof createInspector>;
