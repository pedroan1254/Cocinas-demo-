import { formatEuros } from "../../quote/format";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { designHash, workspaceHash } from "../routes";
import type { ProjectList, ProjectSummary } from "../projectsApi";
import { STATUS_LABELS } from "../projectStatus";
import { timeAgo } from "../timeAgo";

export interface ProjectsViewOptions {
  onNew: () => void;
  onEditClient: (p: ProjectSummary) => void;
  onDuplicate: (p: ProjectSummary) => void;
  onDelete: (p: ProjectSummary) => void;
  /** Texto de búsqueda ya con la espera aplicada. */
  onSearch: (q: string) => void;
}

/** A partir de este porcentaje del máximo se avisa de que quedan pocos proyectos. */
export const LIMIT_WARN_RATIO = 0.9;
export const SEARCH_DELAY = 250;

export function limitMessage(total: number, max: number): string | null {
  if (total >= max) return `Has llegado al máximo de ${max} proyectos. Borra alguno que ya no necesites para crear otro.`;
  if (total >= Math.floor(max * LIMIT_WARN_RATIO)) return `Tienes ${total} de ${max} proyectos: te quedan pocos. Borra los que ya no necesites.`;
  return null;
}

/** Pantalla «Proyectos»: buscador, botón de nuevo proyecto y lista de proyectos en filas. */
export function createProjectsView(root: HTMLElement, opts: ProjectsViewOptions) {
  const heading = h("h1", { id: "projects-title", class: "projects__title", tabindex: -1 }, "Proyectos");
  const newBtn = h("button", { type: "button", class: "btn btn--primary btn--lg", onclick: () => opts.onNew() }, svgIcon(ICONS.plus), "Nuevo proyecto");
  const search = h("input", {
    type: "search",
    id: "projects-search",
    class: "input projects__search",
    placeholder: "Buscar por cliente o título",
    autocomplete: "off",
    maxlength: 80,
    "aria-describedby": "projects-count",
  });
  const count = h("p", { id: "projects-count", class: "projects__count", "aria-live": "polite" });
  const limit = h("p", { class: "projects__limit", role: "status", hidden: true });
  const list = h("ul", { class: "plist", role: "list", "aria-labelledby": "projects-title" });
  const empty = h("div", { class: "projects__empty", hidden: true });
  const error = h("p", { class: "projects__error", role: "alert", hidden: true });

  root.replaceChildren(
    h(
      "div",
      { class: "container projects" },
      h("header", { class: "projects__head" }, h("div", {}, heading, h("p", { class: "projects__lead" }, "Los diseños de tus clientes, listos para enseñarles en la reunión.")), newBtn),
      h("div", { class: "projects__tools" }, h("label", { class: "sr-only", for: "projects-search" }, "Buscar proyectos"), search, count),
      limit,
      error,
      list,
      empty,
    ),
  );

  let timer = 0;
  let query = "";
  search.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const q = search.value.trim();
      if (q === query) return;
      query = q;
      opts.onSearch(q);
    }, SEARCH_DELAY);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && search.value) {
      search.value = "";
      window.clearTimeout(timer);
      if (query) {
        query = "";
        opts.onSearch("");
      }
    }
  });

  const iconBtn = (label: string, icon: string, cls: string, onclick: () => void) =>
    h("button", { type: "button", class: `prow__btn ${cls}`, "aria-label": label, title: label, onclick }, svgIcon(icon));

  function row(p: ProjectSummary, i: number) {
    const name = p.client.name || "Cliente sin nombre";
    const href = p.hasDesign ? workspaceHash(p.id) : designHash(p.id);
    return h(
      "li",
      { class: "prow", style: `--i:${Math.min(i, 12)}` },
      h(
        "div",
        { class: "prow__main" },
        h("a", { class: "prow__open", href }, name, h("span", { class: "sr-only" }, `: abrir el proyecto ${p.title}`)),
        h("span", { class: "prow__title" }, p.title),
      ),
      h("p", { class: "prow__summary" }, p.hasDesign ? p.designSummary || "Diseño listo" : "Sin diseño todavía"),
      h(
        "div",
        { class: "prow__meta" },
        h("p", { class: "prow__total" }, p.quoteTotal != null && p.hasDesign ? formatEuros(p.quoteTotal) : "—", p.quoteTotal != null && p.hasDesign ? h("small", {}, "orientativo") : null),
        h("p", { class: "prow__status" }, h("span", { class: `status-dot status-dot--${p.status}`, "aria-hidden": "true" }), h("span", { class: "sr-only" }, "Estado: "), STATUS_LABELS[p.status]),
        h("p", { class: "prow__time" }, `Modificado ${timeAgo(p.updatedAt)}`),
      ),
      h(
        "div",
        { class: "prow__actions" },
        iconBtn(`Editar datos de ${name}`, ICONS.edit, "", () => opts.onEditClient(p)),
        iconBtn(`Duplicar el proyecto ${p.title}`, ICONS.copy, "", () => opts.onDuplicate(p)),
        iconBtn(`Borrar el proyecto ${p.title}`, ICONS.trash, "prow__btn--danger", () => opts.onDelete(p)),
      ),
    );
  }

  return {
    setLoading() {
      root.setAttribute("aria-busy", "true");
    },
    setError(message: string) {
      root.removeAttribute("aria-busy");
      error.textContent = message;
      error.hidden = false;
    },
    setData(data: ProjectList, q: string) {
      root.removeAttribute("aria-busy");
      error.hidden = true;
      list.replaceChildren(...data.projects.map(row));
      const n = data.projects.length;
      count.textContent = q ? `${n} ${n === 1 ? "resultado" : "resultados"}` : `${data.total} ${data.total === 1 ? "proyecto" : "proyectos"}`;
      const msg = limitMessage(data.total, data.max);
      limit.textContent = msg ?? "";
      limit.hidden = !msg;
      newBtn.disabled = data.total >= data.max;
      list.hidden = n === 0;
      empty.hidden = n > 0;
      if (n === 0) {
        empty.replaceChildren(
          q
            ? h("p", { class: "projects__empty-text" }, `Ningún proyecto coincide con «${q}».`)
            : h(
                "div",
                {},
                h("p", { class: "projects__empty-text" }, "Aún no tienes proyectos. Crea el primero para empezar a diseñar."),
                h("button", { type: "button", class: "btn btn--soft", onclick: () => opts.onNew() }, svgIcon(ICONS.plus), "Nuevo proyecto"),
              ),
        );
      }
    },
    /** Texto actual del buscador (para repetir la búsqueda tras borrar o duplicar). */
    getQuery: () => query,
    focusHeading: () => heading.focus({ preventScroll: true }),
  };
}

export type ProjectsView = ReturnType<typeof createProjectsView>;
