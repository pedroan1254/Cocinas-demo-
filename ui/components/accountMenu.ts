import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import type { AuthState, AuthStore } from "./auth";

export interface AccountMenuOpts {
  store: AuthStore;
  onLogin: () => void;
  onChangePassword: () => void;
  onSignOut: () => void;
}

/**
 * Zona de cuenta de la cabecera: «Acceder» sin sesión; con sesión, el nombre de la
 * tienda con un menú desplegable (patrón de divulgación: botón con aria-expanded).
 */
export function mountAccountMenu(host: HTMLElement, opts: AccountMenuOpts) {
  let open = false;
  let trigger: HTMLButtonElement | null = null;
  let panel: HTMLElement | null = null;

  const close = (restoreFocus: boolean) => {
    if (!open) return;
    open = false;
    panel?.setAttribute("hidden", "");
    trigger?.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (restoreFocus) trigger?.focus();
  };
  function onOutside(e: Event) {
    if (!host.contains(e.target as Node)) close(false);
  }

  function renderAnon() {
    trigger = null;
    panel = null;
    host.replaceChildren(h("button", { type: "button", class: "btn btn--ghost btn--sm account__login", onclick: opts.onLogin }, svgIcon(ICONS.user), h("span", {}, "Acceder")));
  }

  function renderUser(state: AuthState) {
    const menuId = "account-menu";
    const item = (label: string, icon: string, action: () => void) =>
      h(
        "li",
        {},
        h(
          "button",
          {
            type: "button",
            class: "account__item",
            onclick: () => {
              close(false);
              action();
            },
          },
          svgIcon(icon),
          h("span", {}, label),
        ),
      );
    panel = h("div", { class: "account__panel", id: menuId, hidden: true }, h("p", { class: "account__who" }, h("strong", { class: "account__tenant" }, state.tenantName), h("span", {}, h("span", { class: "sr-only" }, "Usuario: "), state.username)), h("ul", { class: "account__list", role: "list" }, item("Cambiar contraseña", ICONS.key, opts.onChangePassword), item("Salir", ICONS.logout, opts.onSignOut)));
    trigger = h(
      "button",
      { type: "button", class: "btn btn--ghost btn--sm account__trigger", "aria-expanded": "false", "aria-controls": menuId, "aria-haspopup": "true" },
      svgIcon(ICONS.user),
      h("span", { class: "account__name" }, state.tenantName),
      svgIcon(ICONS.chevron, "icon account__chevron"),
    );
    trigger.addEventListener("click", () => {
      if (open) return close(true);
      open = true;
      panel!.removeAttribute("hidden");
      trigger!.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", onOutside, true);
      panel!.querySelector<HTMLButtonElement>("button")?.focus();
    });
    host.replaceChildren(h("div", { class: "account" }, trigger, panel));
  }

  host.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  });
  // Si el foco sale del menú con el teclado, se cierra.
  host.addEventListener("focusout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (open && to && !host.contains(to)) close(false);
  });

  const render = (state: AuthState) => {
    close(false);
    if (state.status === "user") renderUser(state);
    else renderAnon();
  };
  render(opts.store.get());
  // Mientras no se sabe si hay sesión no se muestra «Acceder» (evita un parpadeo).
  const sync = (state: AuthState) => {
    host.hidden = state.status === "unknown";
    render(state);
  };
  sync(opts.store.get());
  return opts.store.subscribe(sync);
}
