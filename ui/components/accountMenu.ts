import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import type { AuthState, AuthStore } from "./auth";
import { disclosure, type Disclosure } from "./disclosure";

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
  let menu: Disclosure | null = null;

  function renderAnon() {
    menu = null;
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
            class: "menu__item",
            onclick: () => {
              menu?.close();
              action();
            },
          },
          svgIcon(icon),
          h("span", {}, label),
        ),
      );
    const panel = h("div", { class: "menu__panel", id: menuId, hidden: true }, h("p", { class: "account__who" }, h("strong", { class: "account__tenant" }, state.tenantName), h("span", {}, h("span", { class: "sr-only" }, "Usuario: "), state.username)), h("ul", { class: "menu__list", role: "list" }, item("Cambiar contraseña", ICONS.key, opts.onChangePassword), item("Salir", ICONS.logout, opts.onSignOut)));
    const trigger = h(
      "button",
      { type: "button", class: "btn btn--ghost btn--sm account__trigger menu__trigger", "aria-expanded": "false", "aria-controls": menuId, "aria-haspopup": "true" },
      svgIcon(ICONS.user),
      h("span", { class: "account__name" }, state.tenantName),
      svgIcon(ICONS.chevron, "icon menu__chevron"),
    );
    const wrap = h("div", { class: "account menu" }, trigger, panel);
    menu = disclosure(wrap, trigger, panel);
    host.replaceChildren(wrap);
  }

  const render = (state: AuthState) => {
    menu?.close();
    if (state.status === "user") renderUser(state);
    else renderAnon();
  };
  // Mientras no se sabe si hay sesión no se muestra «Acceder» (evita un parpadeo).
  const sync = (state: AuthState) => {
    host.hidden = state.status === "unknown";
    render(state);
  };
  sync(opts.store.get());
  return opts.store.subscribe(sync);
}
