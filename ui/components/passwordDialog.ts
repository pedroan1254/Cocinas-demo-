import { ApiError, changePassword } from "../api";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { checkNewPassword, PASSWORD_REQUIREMENTS } from "./passwordRules";
import { hidePassword, passwordField } from "./passwordField";

export interface PasswordDialogOpts {
  /** Contraseña cambiada. */
  onDone: () => void;
  /** Solo en el cambio obligatorio: el usuario prefiere cerrar sesión. */
  onSignOut: () => void;
  /** Se cerró sin cambiar (solo en el cambio voluntario). */
  onDismiss: () => void;
}

/** Diálogo de cambio de contraseña. Obligatorio (sin Escape, solo «Salir») o voluntario (cerrable). */
export function createPasswordDialog(opts: PasswordDialogOpts) {
  const current = passwordField({ label: "Contraseña actual", name: "current", autocomplete: "current-password" });
  const next = passwordField({ label: "Contraseña nueva", name: "next", autocomplete: "new-password" });
  const repeat = passwordField({ label: "Repite la contraseña nueva", name: "repeat", autocomplete: "new-password" });
  const reqItems = PASSWORD_REQUIREMENTS.map((text) => h("li", { class: "auth-req" }, h("span", { class: "auth-req__mark", "aria-hidden": "true" }), h("span", {}, text), h("span", { class: "sr-only", "data-state": "" })));
  const title = h("h2", { id: "pw-title", class: "auth-dialog__title" });
  const lead = h("p", { id: "pw-desc", class: "auth-dialog__lead" });
  const error = h("p", { class: "auth-error", "aria-live": "polite" });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--lg auth-submit" }, h("span", { class: "auth-submit__label" }, "Guardar contraseña"));
  const secondary = h("button", { type: "button", class: "btn btn--ghost" });
  const reqs = h("ul", { class: "auth-reqs", "aria-label": "Requisitos de la contraseña nueva" }, ...reqItems);

  const form = h("form", { class: "auth-form", novalidate: true }, current.root, next.root, repeat.root, reqs, error, h("div", { class: "auth-actions" }, secondary, submit));
  const dialog = h(
    "dialog",
    { class: "auth-dialog", "aria-labelledby": "pw-title", "aria-describedby": "pw-desc" },
    h("div", { class: "auth-dialog__body" }, h("div", { class: "auth-dialog__icon", "aria-hidden": "true" }, svgIcon(ICONS.key, "icon")), title, lead, form),
  );
  document.body.append(dialog);

  let forced = false;
  let busy = false;

  const refreshReqs = () => {
    const { met } = checkNewPassword(current.input.value, next.input.value, repeat.input.value);
    reqItems.forEach((li, i) => {
      li.classList.toggle("is-met", met[i]!);
      li.querySelector("[data-state]")!.textContent = met[i] ? " (cumplido)" : "";
    });
  };
  const showError = (msg: string) => {
    error.textContent = msg;
  };
  const setBusy = (b: boolean) => {
    busy = b;
    submit.setAttribute("aria-busy", String(b));
    submit.classList.toggle("is-loading", b);
    submit.querySelector(".auth-submit__label")!.textContent = b ? "Guardando…" : "Guardar contraseña";
    secondary.disabled = b;
  };

  for (const f of [current, next, repeat]) f.input.addEventListener("input", refreshReqs);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const check = checkNewPassword(current.input.value, next.input.value, repeat.input.value);
    if (check.problem) {
      showError(check.problem);
      const target = !current.input.value ? current : next.input.value.length === 0 || !check.met[0] || !check.met[1] ? next : repeat;
      target.input.focus();
      return;
    }
    showError("");
    setBusy(true);
    try {
      await changePassword(current.input.value, next.input.value);
      setBusy(false);
      dialog.close("ok");
      opts.onDone();
    } catch (err) {
      setBusy(false);
      showError(err instanceof ApiError ? err.message : "No hemos podido cambiar la contraseña. Inténtalo de nuevo.");
      (err instanceof ApiError && err.status === 400 && /actual/i.test(err.message) ? current : next).input.focus();
    }
  });

  secondary.addEventListener("click", () => {
    if (forced) {
      dialog.close("signout");
      opts.onSignOut();
    } else {
      dialog.close();
    }
  });
  // Escape: solo en el cambio voluntario. En el obligatorio, la única salida es «Salir».
  dialog.addEventListener("cancel", (e) => {
    if (forced || busy) e.preventDefault();
  });
  dialog.addEventListener("close", () => {
    for (const f of [current, next, repeat]) {
      f.input.value = "";
      hidePassword(f);
    }
    if (dialog.returnValue !== "ok" && dialog.returnValue !== "signout") opts.onDismiss();
    dialog.returnValue = "";
  });

  return {
    open(isForced: boolean) {
      if (dialog.open) return;
      forced = isForced;
      title.textContent = isForced ? "Elige una contraseña nueva" : "Cambiar contraseña";
      lead.textContent = isForced
        ? "Estás usando una contraseña temporal. Por seguridad, elige una nueva para seguir diseñando."
        : "Escribe tu contraseña actual y elige una nueva.";
      secondary.textContent = isForced ? "Salir" : "Cancelar";
      showError("");
      setBusy(false);
      refreshReqs();
      dialog.showModal();
      current.input.focus();
    },
    isOpen: () => dialog.open,
  };
}
