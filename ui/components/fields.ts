import type { FinishOption } from "../../config/catalog";
import { h, nextId, svgIcon } from "../dom";

/**
 * Campos de formulario accesibles y reutilizables. Cada campo lleva
 * `data-path` (p. ej. "room.length") para enlazar los errores de validación.
 */

export interface NumberFieldOpts {
  label: string;
  path: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: string;
  compact?: boolean;
  onInput: (v: number) => void;
}

export function numberField(o: NumberFieldOpts): HTMLElement {
  const id = nextId("n");
  const hintId = o.hint ? `${id}-hint` : null;
  const errId = `${id}-error`;
  const input = h("input", {
    id,
    type: "number",
    inputmode: "decimal",
    class: "input input--number",
    value: Number.isFinite(o.value) ? String(o.value) : "",
    min: o.min,
    max: o.max,
    step: o.step ?? 1,
    "data-path": o.path,
    "aria-describedby": [hintId, errId].filter(Boolean).join(" "),
    autocomplete: "off",
  });
  input.addEventListener("input", () => o.onInput(input.value === "" ? Number.NaN : input.valueAsNumber));
  return h(
    "div",
    { class: `field${o.compact ? " field--compact" : ""}` },
    h("label", { class: "field__label", for: id }, o.label),
    h("div", { class: "input-unit" }, input, h("span", { class: "input-unit__suffix", "aria-hidden": "true" }, o.unit ?? "cm")),
    o.hint ? h("p", { class: "field__hint", id: hintId! }, o.hint) : null,
    h("p", { class: "field__error", id: errId, "aria-live": "polite" }),
  );
}

export interface SelectFieldOpts<T extends string> {
  label: string;
  path: string;
  value: T;
  options: readonly { value: T; label: string }[];
  compact?: boolean;
  onChange: (v: T) => void;
}

export function selectField<T extends string>(o: SelectFieldOpts<T>): HTMLElement {
  const id = nextId("s");
  const select = h(
    "select",
    { id, class: "input input--select", "data-path": o.path, "aria-describedby": `${id}-error` },
    ...o.options.map((opt) => h("option", { value: opt.value, selected: opt.value === o.value }, opt.label)),
  );
  select.addEventListener("change", () => o.onChange(select.value as T));
  return h(
    "div",
    { class: `field${o.compact ? " field--compact" : ""}` },
    h("label", { class: "field__label", for: id }, o.label),
    select,
    h("p", { class: "field__error", id: `${id}-error`, "aria-live": "polite" }),
  );
}

export interface SegmentedOpts<T extends string> {
  legend: string;
  name: string;
  path: string;
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
}

/** Grupo de opciones excluyentes con aspecto de control segmentado (radios nativos). */
export function segmented<T extends string>(o: SegmentedOpts<T>): HTMLFieldSetElement {
  const name = nextId(o.name);
  return h(
    "fieldset",
    { class: "segmented", "data-path": o.path, style: `--seg-n:${o.options.length}` },
    h("legend", { class: "field__label" }, o.legend),
    h(
      "div",
      { class: "segmented__options" },
      ...o.options.map((opt) => {
        const input = h("input", { type: "radio", name, value: opt.value, checked: opt.value === o.value, class: "segmented__input" });
        input.addEventListener("change", () => input.checked && o.onChange(opt.value));
        return h(
          "label",
          { class: "segmented__option" },
          input,
          h("span", { class: "segmented__text" }, opt.label, opt.hint ? h("small", {}, opt.hint) : null),
        );
      }),
    ),
  );
}

export interface SwatchGroupOpts {
  legend: string;
  name: string;
  path: string;
  value: string;
  options: FinishOption[];
  size?: "sm" | "md";
  onChange: (id: string) => void;
}

/** Muestras de acabado (radios nativos con chip de color). */
export function swatchGroup(o: SwatchGroupOpts): HTMLFieldSetElement {
  const name = nextId(o.name);
  const current = h("span", { class: "swatches__current" }, o.options.find((f) => f.id === o.value)?.label ?? "");
  const fs = h(
    "fieldset",
    { class: `swatches swatches--${o.size ?? "md"}`, "data-path": o.path },
    h("legend", { class: "field__label" }, o.legend, h("span", { class: "sr-only" }, ": "), current),
    h(
      "div",
      { class: "swatches__grid" },
      ...o.options.map((f) => {
        const input = h("input", { type: "radio", name, value: f.id, checked: f.id === o.value, class: "swatch__input" });
        input.addEventListener("change", () => {
          if (!input.checked) return;
          current.textContent = f.label;
          o.onChange(f.id);
        });
        const chip = h("span", { class: `swatch__chip swatch__chip--${f.texture}`, "aria-hidden": "true" });
        chip.style.setProperty("--sw1", f.color);
        chip.style.setProperty("--sw2", f.color2 ?? f.color);
        return h("label", { class: "swatch", title: f.label }, input, chip, h("span", { class: "swatch__label" }, f.label));
      }),
    ),
  );
  return fs;
}

export function setRadioValue(root: ParentNode, value: string) {
  root.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((r) => (r.checked = r.value === value));
}

export function iconButton(label: string, icon: string, attrs: Record<string, string | EventListener | boolean> = {}) {
  return h("button", { type: "button", class: "btn btn--icon", "aria-label": label, title: label, ...attrs }, svgIcon(icon));
}

/** Pinta los errores de validación en los campos marcados con data-path. */
export function paintErrors(root: ParentNode, errors: Map<string, string>, shouldShow: (path: string) => boolean) {
  root.querySelectorAll<HTMLElement>("[data-path]").forEach((el) => {
    const path = el.dataset.path!;
    const msg = shouldShow(path) ? errors.get(path) : undefined;
    const field = el.closest(".field, .segmented, .swatches");
    const errEl = field?.querySelector<HTMLElement>(".field__error");
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      if (msg) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
    }
    field?.classList.toggle("is-invalid", Boolean(msg));
    if (errEl && errEl.textContent !== (msg ?? "")) errEl.textContent = msg ?? "";
  });
}

export interface TextFieldOpts {
  label: string;
  path: string;
  value: string;
  type?: "text" | "email" | "tel";
  multiline?: boolean;
  optional?: boolean;
  maxlength?: number;
  autocomplete?: string;
  hint?: string;
  onInput: (v: string) => void;
  onBlur?: () => void;
}

/** Campo de texto (o área de texto) con etiqueta, ayuda y zona de error enlazada por `data-path`. */
export function textField(o: TextFieldOpts): { root: HTMLElement; input: HTMLInputElement | HTMLTextAreaElement } {
  const id = nextId("t");
  const hintId = o.hint ? `${id}-hint` : null;
  const attrs = {
    id,
    class: o.multiline ? "input input--textarea" : "input",
    value: o.value,
    maxlength: o.maxlength,
    "data-path": o.path,
    autocomplete: o.autocomplete ?? "off",
    "aria-describedby": [hintId, `${id}-error`].filter(Boolean).join(" "),
  };
  const input = o.multiline
    ? h("textarea", { ...attrs, rows: 3 })
    : h("input", { ...attrs, type: o.type ?? "text", ...(o.type === "email" ? { autocapitalize: "none", spellcheck: false } : {}) });
  input.addEventListener("input", () => o.onInput(input.value));
  if (o.onBlur) input.addEventListener("blur", o.onBlur);
  const root = h(
    "div",
    { class: "field" },
    h("label", { class: "field__label", for: id }, o.label, o.optional ? h("span", { class: "field__optional" }, " (opcional)") : null),
    input,
    o.hint ? h("p", { class: "field__hint", id: hintId! }, o.hint) : null,
    h("p", { class: "field__error", id: `${id}-error`, "aria-live": "polite" }),
  );
  return { root, input };
}
