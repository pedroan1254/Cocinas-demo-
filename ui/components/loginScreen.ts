import { brand } from "../../config/brand";
import { ApiError, login, type SessionInfo } from "../api";
import { h, svgIcon } from "../dom";
import { hidePassword, passwordField } from "./passwordField";

export interface LoginScreenOpts {
  onSuccess: (info: SessionInfo) => void;
}

/** Pantalla de acceso a pantalla completa: es la entrada de la aplicación cuando no hay sesión. */
export function createLoginScreen(host: HTMLElement, opts: LoginScreenOpts) {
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
  const error = h("p", { class: "auth-error", "aria-live": "polite" });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--lg auth-submit" }, h("span", { class: "auth-submit__label" }, "Entrar"));

  const form = h(
    "form",
    { class: "auth-form login__form", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: "login-user" }, "Usuario"), user),
    pw.root,
    error,
    submit,
  );

  host.replaceChildren(
    h("div", { class: "login__glow", "aria-hidden": "true" }),
    h(
      "div",
      { class: "login__panel" },
      h("div", { class: "login__brand" }, h("span", { class: "brand__logo" }, svgIcon(brand.logoSvg, "brand__logo-svg")), h("span", { class: "login__brand-name" }, brand.productName)),
      h("span", { class: "login__line", "aria-hidden": "true" }),
      h("h1", { id: "login-title", class: "login__title" }, "Acceso para diseñadores"),
      h("p", { class: "login__lead" }, `Entra con el usuario y la contraseña de tu empresa para preparar las cocinas de tus clientes.`),
      form,
      h("p", { class: "login__foot" }, `¿Sin acceso? Contacta con ${brand.name}.`),
    ),
  );
  host.setAttribute("aria-labelledby", "login-title");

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
      hidePassword(pw);
      setBusy(false);
      opts.onSuccess(info);
    } catch (err) {
      setBusy(false);
      showError(err instanceof ApiError ? err.message : "No hemos podido iniciar sesión. Inténtalo de nuevo.");
      pw.input.select();
    }
  });

  return {
    /** Prepara la pantalla para mostrarla de nuevo (tras cerrar sesión o caducar). */
    reset() {
      pw.input.value = "";
      hidePassword(pw);
      showError("");
      setBusy(false);
    },
    focus: () => user.focus(),
  };
}

export type LoginScreen = ReturnType<typeof createLoginScreen>;
