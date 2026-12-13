import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";

export interface PasswordFieldOpts {
  label: string;
  name: string;
  autocomplete: "current-password" | "new-password";
  hint?: string;
}

export interface PasswordField {
  root: HTMLElement;
  input: HTMLInputElement;
}

/** Campo de contraseña con etiqueta visible y botón de mostrar/ocultar. */
export function passwordField(o: PasswordFieldOpts): PasswordField {
  const id = nextId("pw");
  const hintId = o.hint ? `${id}-hint` : undefined;
  const input = h("input", {
    id,
    name: o.name,
    type: "password",
    class: "input auth-input",
    autocomplete: o.autocomplete,
    autocapitalize: "none",
    spellcheck: false,
    required: true,
    maxlength: 200,
    "aria-describedby": hintId,
  });
  const toggle = h("button", { type: "button", class: "auth-reveal", "aria-label": `Mostrar ${o.label.toLowerCase()}`, "aria-controls": id });
  const sync = () => {
    const shown = input.type === "text";
    toggle.replaceChildren(svgIcon(shown ? ICONS.eyeOff : ICONS.eye));
    toggle.setAttribute("aria-label", `${shown ? "Ocultar" : "Mostrar"} ${o.label.toLowerCase()}`);
  };
  toggle.addEventListener("click", () => {
    input.type = input.type === "password" ? "text" : "password";
    sync();
    input.focus();
  });
  sync();
  const root = h(
    "div",
    { class: "field" },
    h("label", { class: "field__label", for: id }, o.label),
    h("div", { class: "auth-pw" }, input, toggle),
    o.hint ? h("p", { class: "field__hint", id: hintId }, o.hint) : null,
  );
  return { root, input };
}

/** Vuelve a ocultar la contraseña (al reabrir un diálogo). */
export function hidePassword(f: PasswordField) {
  if (f.input.type === "text") f.root.querySelector<HTMLButtonElement>(".auth-reveal")?.click();
}
