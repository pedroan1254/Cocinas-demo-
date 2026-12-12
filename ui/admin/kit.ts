import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import type { AdminConfig, Tenant } from "./api";

export interface Ctx {
  admin: { email: string };
  config: AdminConfig;
  /** Devuelve false si el usuario ya navegó a otra vista (para descartar respuestas tardías). */
  current: () => boolean;
  /** Navega por hash. */
  go: (hash: string) => void;
  setTitle: (t: string) => void;
}

export const statusBadge = (s: Tenant["status"]) =>
  h("span", { class: `badge badge--${s}` }, h("span", { class: "badge__dot", "aria-hidden": "true" }), s === "active" ? "Activa" : "Suspendida");

export function pageHead(title: string, ...actions: (Node | null)[]) {
  return h("div", { class: "page-head" }, h("h1", { class: "page-title", tabindex: -1 }, title), h("div", { class: "page-head__actions" }, ...actions));
}

export function errorState(message: string, retry: () => void) {
  return h(
    "div",
    { class: "state state--error", role: "alert" },
    svgIcon(ICONS.alert),
    h("p", { class: "state__title" }, "No se han podido cargar los datos"),
    h("p", { class: "state__text" }, message),
    h("button", { type: "button", class: "btn btn--secondary", onclick: retry }, svgIcon(ICONS.refresh), "Reintentar"),
  );
}

export function emptyState(title: string, text: string, ...actions: Node[]) {
  return h("div", { class: "state" }, h("p", { class: "state__title" }, title), h("p", { class: "state__text" }, text), actions.length ? h("div", { class: "row row--center" }, ...actions) : null);
}

/** Bloques esqueleto (decorativos, ocultos a lectores; el contenedor anuncia la carga). */
export function skeleton(lines: number, cls = "") {
  return h("div", { class: `skeleton ${cls}`, "aria-hidden": "true" }, ...Array.from({ length: lines }, () => h("span", { class: "skeleton__line" })));
}

export const loadingRegion = (label: string, ...children: Node[]) => h("div", { role: "status", "aria-busy": "true", "aria-label": label }, ...children);
