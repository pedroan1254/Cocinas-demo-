import { brand } from "../../config/brand";
import { ApiError, login, type SessionInfo } from "../api";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { hidePassword, passwordField } from "./passwordField";

export interface LoginDialogOpts {
  onSuccess: (info: SessionInfo) => void;
  /** El usuario cierra el diálogo sin entrar. */
  onDismiss: () => void;
}

/** Diálogo modal de acceso de tiendas. */
export function createLoginDialog(opts: LoginDialogOpts) {
  const user = h("input", {
    id: "login-user",
    name: "username",
    type: "text",
    class: "input auth-input",
    autocomplete: "username",
    autocapitalize: "none",
    spellcheck: false,
    required: true,
    maxlength: 100,
  });
  const pw = passwordField({ label: "Contraseña", name: "password", autocomplete: "current-password" });
  const error = h("p", { class: "auth-error", "aria-live": "polite", "data-error": "" });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--lg auth-submit" }, h("span", { class: "auth-submit__label" }, "Entrar"));
  const cancel = h("button", { type: "button", class: "btn btn--ghost", onclick: () => dialog.close() }, "Cancelar");

  const form = h(
    "form",
    { class: "auth-form", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: "login-user" }, "Usuario"), user),
    pw.root,
    error,
    h("div", { class: "auth-actions" }, cancel, submit),
  );
  const dialog = h(
    "dialog",
    { class: "auth-dialog", "aria-labelledby": "login-title", "aria-describedby": "login-desc" },
    h(
      "div",
      { class: "auth-dialog__body" },
      h("div", { class: "auth-dialog__icon", "aria-hidden": "true" }, svgIcon(ICONS.user, "icon")),
      h("h2", { id: "login-title", class: "auth-dialog__title" }, "Accede a tu tienda"),
      h("p", { id: "login-desc", class: "auth-dialog__lead" }, `Entra con el usuario y la contraseña que te ha dado ${brand.name} para diseñar cocinas.`),
      form,
    ),
  );
  document.body.append(dialog);

  let busy = false;
  const setBusy = (b: boolean) => {
    busy = b;
    submit.setAttribute("aria-busy", String(b));
    submit.classList.toggle("is-loading", b);
    submit.querySelector(".auth-submit__label")!.textContent = b ? "Entrando…" : "Entrar";
    user.readOnly = b;
    pw.input.readOnly = b;
  };
  const showError = (msg: string) => {
    error.textContent = msg;
    const bad = msg ? "true" : "false";
    user.setAttribute("aria-invalid", bad);
    pw.input.setAttribute("aria-invalid", bad);
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const username = user.value.trim();
    if (!username) return void (showError("Escribe tu usuario."), user.focus());
    if (!pw.input.value) return void (showError("Escribe tu contraseña."), pw.input.focus());
    showError("");
    setBusy(true);
    try {
      const info = await login(username, pw.input.value);
      pw.input.value = "";
      setBusy(false);
      dialog.close("ok");
      opts.onSuccess(info);
    } catch (err) {
      setBusy(false);
      showError(err instanceof ApiError ? err.message : "No hemos podido iniciar sesión. Inténtalo de nuevo.");
      pw.input.select();
    }
  });
  dialog.addEventListener("close", () => {
    pw.input.value = "";
    hidePassword(pw);
    if (dialog.returnValue !== "ok") opts.onDismiss();
    dialog.returnValue = "";
  });
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });

  return {
    open() {
      if (dialog.open) return;
      showError("");
      setBusy(false);
      dialog.showModal();
      user.focus();
    },
    isOpen: () => dialog.open,
  };
}
