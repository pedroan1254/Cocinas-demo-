import { brand } from "../../config/brand";
import { h, nextId, svgIcon } from "../dom";
import { AdminApiError, api } from "./api";
import { setBusy } from "./dialogs";

export function loginView(root: HTMLElement, onLogin: (email: string) => void, notice?: string) {
  const emailId = nextId("lg");
  const pwId = nextId("lg");
  const msgId = nextId("lg");
  const email = h("input", { id: emailId, class: "input", type: "email", name: "email", autocomplete: "username", autocapitalize: "none", spellcheck: false, required: true, "aria-describedby": msgId });
  const pw = h("input", { id: pwId, class: "input input--with-action", type: "password", name: "password", autocomplete: "current-password", required: true, "aria-describedby": msgId });
  const msg = h("p", { id: msgId, class: "form-error", "aria-live": "polite", hidden: !notice }, notice ?? "");
  const toggle = h("button", { type: "button", class: "input-action", "aria-pressed": "false", "aria-controls": pwId }, "Mostrar");
  toggle.addEventListener("click", () => {
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    toggle.textContent = show ? "Ocultar" : "Mostrar";
    toggle.setAttribute("aria-pressed", String(show));
  });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--block" }, "Entrar");
  const form = h(
    "form",
    {
      class: "login__form",
      novalidate: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        msg.hidden = true;
        email.removeAttribute("aria-invalid");
        pw.removeAttribute("aria-invalid");
        if (!email.value.trim() || !pw.value) {
          const bad = !email.value.trim() ? email : pw;
          bad.setAttribute("aria-invalid", "true");
          msg.textContent = !email.value.trim() ? "Escribe tu correo electrónico." : "Escribe tu contraseña.";
          msg.hidden = false;
          bad.focus();
          return;
        }
        setBusy(submit, true, "Entrando…");
        try {
          const r = await api.login(email.value.trim(), pw.value);
          onLogin(r.admin.email);
        } catch (err) {
          setBusy(submit, false);
          const e2 = err as AdminApiError;
          msg.textContent = e2.status === 401 ? "Correo o contraseña incorrectos. Revisa los datos e inténtalo de nuevo." : e2.message;
          msg.hidden = false;
          if (e2.status === 401) {
            pw.setAttribute("aria-invalid", "true");
            pw.select();
          }
        }
      },
    },
    h("div", { class: "field" }, h("label", { class: "field__label", for: emailId }, "Correo electrónico"), email),
    h("div", { class: "field" }, h("label", { class: "field__label", for: pwId }, "Contraseña"), h("div", { class: "input-wrap" }, pw, toggle)),
    msg,
    submit,
  );
  root.replaceChildren(
    h(
      "main",
      { id: "contenido", class: "login" },
      h(
        "div",
        { class: "login__card" },
        h("div", { class: "brandmark" }, svgIcon(brand.logoSvg, "brandmark__logo"), h("span", { class: "brandmark__name" }, brand.name), h("span", { class: "brandmark__tag" }, "Administración")),
        h("h1", { class: "login__title", tabindex: -1 }, "Acceso de administración"),
        h("p", { class: "login__lead" }, "Solo para el equipo que gestiona las tiendas."),
        form,
      ),
    ),
  );
}
