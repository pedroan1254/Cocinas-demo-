import { brand } from "../../config/brand";
import type { KitchenDesign } from "../../schema/design";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { createInspector, type UpperChoice } from "./inspector";
import { describeElement } from "./names";
import {
  addModule,
  addUpper,
  isError,
  locate,
  moveModule,
  moveModuleBy,
  removeModule,
  removeUpper,
  setModuleType,
  setModuleWidth,
  setUpperType,
  setUpperWidth,
  uppersOver,
  type EditResult,
} from "./operations";
import { createPlanLayer, type PlanLayerName } from "./planLayer";
import { createStatus } from "./status";

export interface EditorOptions {
  getDesign: () => KitchenDesign | null;
  /** Aplica el diseño editado: un paso de deshacer, actualización de escena, paneles y guardado. */
  commit: (design: KitchenDesign) => void;
  /** Entrar o salir del modo edición (activa la selección en 3D, etc.). */
  onActiveChange: (active: boolean) => void;
  /** Elemento seleccionado (para resaltarlo en 3D). */
  onSelectionChange: (id: string | null) => void;
  announce: (message: string) => void;
}

/**
 * Editor manual de muebles. No hace llamadas al servidor: todo se calcula en
 * el navegador con el motor de reglas compartido (`validation/`).
 */
export function createEditor(opts: EditorOptions) {
  let active = false;
  let selectedId: string | null = null;
  let layer: PlanLayerName = "base";
  let locked = false;
  let statusText = "";

  const plan = createPlanLayer({
    onSelect: (id, source) => select(id, source),
    onDrop: (id, to) => run(moveModule(design(), id, to), "Módulo movido"),
    onNudge: (id, delta) => run(moveModuleBy(design(), id, delta), "Módulo movido"),
    onDelete: (id) => run(removeModule(design(), id), "Módulo eliminado"),
    isLocked: () => locked,
  });

  const design = () => opts.getDesign()!;

  const status = createStatus((id) => select(id, "keyboard", true));

  const inspector = createInspector({
    setType: (id, type) => run(setModuleType(design(), id, type), "Tipo cambiado"),
    setWidth: (id, w) => run(setModuleWidth(design(), id, w), "Ancho cambiado"),
    move: (id, delta) => run(moveModuleBy(design(), id, delta), "Módulo movido"),
    add: (id, side) => run(addModule(design(), id, side), "Módulo añadido"),
    remove: (id) => run(removeModule(design(), id), "Módulo eliminado"),
    chooseUpper: (moduleId, choice) => run(chooseUpper(moduleId, choice), choice === "none" ? "Alto quitado" : "Alto actualizado"),
    setUpperType: (id, type) => run(setUpperType(design(), id, type), "Tipo de alto cambiado"),
    setUpperWidth: (id, w) => run(setUpperWidth(design(), id, w), "Ancho del alto cambiado"),
    removeUpper: (id) => run(removeUpper(design(), id), "Alto eliminado"),
    close: () => select(null, "keyboard"),
  });

  function chooseUpper(moduleId: string, choice: UpperChoice): EditResult {
    const d = design();
    const over = uppersOver(d, moduleId)[0];
    if (choice === "none") return over ? removeUpper(d, over.id) : { error: "Este módulo no tiene alto encima." };
    if (!over) return addUpper(d, moduleId, choice);
    if (over.type === choice) return { error: "Ya tiene ese alto." };
    return setUpperType(d, over.id, choice);
  }

  /* ---------- Barra de edición y conmutador ---------- */
  const toggleBtn = h(
    "button",
    { type: "button", class: "btn btn--quiet btn--sm ed-toggle", "aria-pressed": "false", "aria-label": "Editar muebles", onclick: () => setActive(!active) },
    svgIcon(ICONS.edit),
    h("span", { class: "ed-toggle__long" }, "Editar muebles"),
    h("span", { class: "ed-toggle__short", "aria-hidden": "true" }, "Editar"),
  );

  const layerBtn = (value: PlanLayerName, text: string) =>
    h("button", { type: "button", class: "ed-seg__btn", "aria-pressed": String(value === layer), "data-layer": value, onclick: () => setLayer(value) }, text);
  const baseBtn = layerBtn("base", "Bajos");
  const upperBtn = layerBtn("upper", "Altos");
  const doneBtn = h("button", { type: "button", class: "btn btn--primary btn--sm ed-done", onclick: () => setActive(false) }, svgIcon(ICONS.check), h("span", {}, "Listo"));
  const bar = h(
    "div",
    { class: "ed-bar", hidden: true },
    h("div", { class: "ed-seg ed-seg--layer", role: "group", "aria-label": "Qué muebles se tocan en la planta" }, baseBtn, upperBtn),
    status.el,
    doneBtn,
  );

  function setLayer(next: PlanLayerName) {
    layer = next;
    baseBtn.setAttribute("aria-pressed", String(next === "base"));
    upperBtn.setAttribute("aria-pressed", String(next === "upper"));
    plan.setLayer(next);
  }

  function setActive(on: boolean) {
    if (on === active) return;
    if (on && locked) return;
    active = on;
    toggleBtn.setAttribute("aria-pressed", String(on));
    bar.hidden = !on;
    inspector.el.hidden = !on;
    plan.setEnabled(on);
    if (!on) {
      status.close();
      select(null, "keyboard");
      toggleBtn.focus({ preventScroll: true });
    } else {
      const d = opts.getDesign();
      if (d) {
        status.update(d);
        inspector.render(d, selectedId);
      }
      inspector.message("");
    }
    opts.onActiveChange(on);
    opts.announce(on ? "Edición de muebles activada. Elige un mueble en la planta o en la vista 3D." : "Edición de muebles terminada.");
  }
  inspector.el.hidden = true;

  /* ---------- Selección ---------- */
  function select(id: string | null, source: "pointer" | "keyboard", scroll = false) {
    const d = opts.getDesign();
    if (id && (!d || !describeElement(d, id))) id = null;
    const changed = id !== selectedId;
    selectedId = id;
    if (id && d) {
      const info = describeElement(d, id)!;
      setLayer(info.kind === "upper" ? "upper" : "base");
    }
    plan.setSelected(id, scroll);
    if (d) inspector.render(d, id);
    if (changed) inspector.message(locked ? "Espera a que Nova termine para editar." : "");
    opts.onSelectionChange(id);
    if (changed && id && d && source === "pointer") {
      const info = describeElement(d, id)!;
      opts.announce(`${info.name}, ${info.width} cm, ${info.where}, seleccionado`);
    }
  }

  /* ---------- Edición ---------- */
  function run(result: EditResult, okText: string) {
    if (!active) return;
    if (locked) {
      inspector.message("Espera a que Nova termine para editar.", "error");
      return;
    }
    if (isError(result)) {
      inspector.message(result.error, "error");
      return;
    }
    const hadFocus = plan.hasFocus();
    if (result.select !== undefined) selectedId = result.select;
    opts.commit(result.design);
    inspector.message(result.notice ?? "", "info");
    if (hadFocus && selectedId) plan.focusSelected();
    opts.announce(`${okText}. ${statusText}`);
  }

  return {
    toggleBtn,
    bar,
    inspector: inspector.el,
    get active() {
      return active;
    },
    get selectedId() {
      return selectedId;
    },
    setActive,
    isDragging: () => plan.isDragging(),
    select: (id: string | null) => select(id, "pointer", true),
    /** Desplaza la planta para que la selección quede a la vista (por encima de la hoja inferior en móvil). */
    reveal: () => plan.reveal(),
    /** Llamar tras cada cambio del diseño mostrado, con la planta recién creada (o null si no hay). */
    render(d: KitchenDesign, svg: SVGSVGElement | null) {
      if (selectedId && !locate(d, selectedId)) {
        selectedId = null;
        opts.onSelectionChange(null);
      }
      if (svg) plan.attach(svg, d, selectedId);
      statusText = active ? status.update(d) : "";
      if (active) {
        inspector.render(d, selectedId);
        opts.onSelectionChange(selectedId);
      }
    },
    /** Esc fuera de la planta (inspector, barra): suelta la selección. */
    escape(e: KeyboardEvent) {
      if (!active || e.defaultPrevented || !selectedId) return;
      e.preventDefault();
      select(null, "keyboard");
    },
    setLocked(value: boolean) {
      locked = value;
      inspector.setLocked(value);
      toggleBtn.disabled = value && !active;
      toggleBtn.title = value ? `Espera a que ${brand.assistant.name} termine.` : "";
      if (active) {
        if (value && plan.isDragging()) plan.cancelDrag();
        inspector.message(value ? `Espera a que ${brand.assistant.name} termine para editar.` : "");
      }
    },
  };
}

export type Editor = ReturnType<typeof createEditor>;
