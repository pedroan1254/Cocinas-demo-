import "@fontsource-variable/geologica/wght.css";
import "@fontsource-variable/instrument-sans/index.css";
import "../styles/tokens.css";
import "../styles/admin.css";

import { brand } from "../../config/brand";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { toast } from "../components/toast";
import { activityView } from "./activity";
import { AdminApiError, api, setUnauthorizedHandler, type AdminConfig } from "./api";
import { detailView } from "./detail";
import type { Ctx } from "./kit";
import { loginView } from "./login";
import { tenantsView } from "./tenants";

const app = document.getElementById("app")!;

let admin: { email: string } | null = null;
let config: AdminConfig | null = null;
let token = 0;
let main: HTMLElement | null = null;
let navLinks: Record<string, HTMLAnchorElement> = {};

function showLogin(notice?: string) {
  admin = null;
  token++;
  document.title = `Acceso · Administración · ${brand.name}`;
  loginView(app, async (email) => {
    admin = email ? { email } : null;
    await boot();
  }, notice);
  app.querySelector<HTMLElement>("h1")?.focus();
}

setUnauthorizedHandler(() => {
  if (admin) showLogin("Tu sesión ha caducado. Vuelve a iniciar sesión.");
});

function shell() {
  const link = (key: string, href: string, label: string) => {
    const a = h("a", { class: "nav__link", href }, label);
    navLinks[key] = a;
    return a;
  };
  navLinks = {};
  const logout = h("button", { type: "button", class: "btn btn--quiet btn--sm" }, svgIcon(ICONS.door), "Cerrar sesión");
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try {
      await api.logout();
    } catch {
      /* da igual: se vuelve al acceso */
    }
    showLogin();
  });
  main = h("main", { id: "contenido", class: "main" });
  app.replaceChildren(
    h("a", { class: "skip-link", href: "#contenido", onclick: (e: Event) => (e.preventDefault(), main?.querySelector<HTMLElement>("h1")?.focus()) }, "Saltar al contenido"),
    h(
      "header",
      { class: "topbar" },
      h(
        "div",
        { class: "topbar__inner" },
        h("a", { class: "brandmark", href: "#/tiendas", "aria-label": `${brand.name}, administración` }, svgIcon(brand.logoSvg, "brandmark__logo"), h("span", { class: "brandmark__name" }, brand.name), h("span", { class: "brandmark__tag" }, "Administración")),
        h("nav", { class: "nav", "aria-label": "Principal" }, link("tiendas", "#/tiendas", "Tiendas"), link("actividad", "#/actividad", "Actividad")),
        h("div", { class: "topbar__user" }, h("span", { class: "topbar__email" }, admin!.email), logout),
      ),
    ),
    main,
  );
}

function route() {
  if (!admin || !config || !main) return;
  const my = ++token;
  const hash = location.hash || "#/tiendas";
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const ctx: Ctx = {
    admin,
    config,
    current: () => my === token,
    go: (hsh) => {
      location.hash = hsh;
    },
    setTitle: (t) => {
      if (my === token) document.title = `${t} · Administración · ${brand.name}`;
    },
  };
  let section = "tiendas";
  if (parts[0] === "actividad") {
    section = "actividad";
    activityView(main, ctx);
  } else if (parts[0] === "tiendas" && parts[1]) {
    detailView(main, ctx, decodeURIComponent(parts[1]));
  } else if (parts[0] === "tiendas" || parts.length === 0) {
    tenantsView(main, ctx);
  } else {
    location.replace("#/tiendas");
    return;
  }
  for (const [k, a] of Object.entries(navLinks)) {
    if (k === section) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  // Gestión del foco: el título de la nueva vista recibe el foco y se anuncia.
  main.querySelector<HTMLElement>("h1")?.focus({ preventScroll: false });
  window.scrollTo(0, 0);
}

async function boot() {
  try {
    config = await api.config();
  } catch (e) {
    if (e instanceof AdminApiError && e.status === 401) return showLogin();
    app.replaceChildren(h("main", { id: "contenido", class: "login" }, h("div", { class: "login__card" }, h("h1", { class: "login__title", tabindex: -1 }, "No se puede cargar el panel"), h("p", { class: "login__lead" }, e instanceof Error ? e.message : "Error desconocido."), h("button", { type: "button", class: "btn btn--primary", onclick: () => void start() }, "Reintentar"))));
    return;
  }
  if (!location.hash || location.hash === "#") location.hash = "#/tiendas";
  shell();
  route();
}

async function start() {
  try {
    const r = await api.me();
    admin = r.admin;
    await boot();
  } catch (e) {
    if (e instanceof AdminApiError && e.status === 401) showLogin();
    else {
      showLogin();
      toast("No se pudo comprobar la sesión.", "error");
    }
  }
}

window.addEventListener("hashchange", route);
void start();
