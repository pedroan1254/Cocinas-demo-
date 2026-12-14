import { brand } from "../../config/brand";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { PROJECT_STATUS_IDS, STATUS_LABELS, type ProjectStatusId } from "../projectStatus";
import { SYNC_TEXT, type SyncState } from "../projectSync";

export interface AppBarOptions {
  onStatusChange: (status: ProjectStatusId) => void;
  onEditClient: () => void;
}

export interface AppBarProject {
  title: string;
  clientName: string;
  status: ProjectStatusId;
}

/**
 * Barra superior de la aplicación (con sesión): marca, «Proyectos», datos del proyecto abierto
 * (título, cliente, estado, indicador de guardado) y la zona de cuenta.
 * El alto real se publica en `--header-h` para que el resto de la interfaz se coloque bien.
 */
export function createAppBar(header: HTMLElement, opts: AppBarOptions) {
  const accountHost = h("div", { class: "app-bar__account" });
  const title = h("p", { class: "app-bar__title" });
  const clientBtn = h("button", { type: "button", class: "app-bar__client", title: "Editar datos del cliente", onclick: () => opts.onEditClient() });
  const dot = h("span", { class: "status-dot", "aria-hidden": "true" });
  const select = h(
    "select",
    { class: "app-bar__status-select", id: "app-status", onchange: () => opts.onStatusChange(select.value as ProjectStatusId) },
    ...PROJECT_STATUS_IDS.map((s) => h("option", { value: s }, STATUS_LABELS[s])),
  );
  const save = h("p", { class: "app-bar__save", role: "status", "aria-live": "polite" });
  const projectBox = h(
    "div",
    { class: "app-bar__project", hidden: true },
    h("div", { class: "app-bar__who" }, title, clientBtn),
    h("div", { class: "app-bar__status" }, dot, h("label", { class: "sr-only", for: "app-status" }, "Estado del proyecto"), select),
    save,
  );

  header.replaceChildren(
    h(
      "div",
      { class: "app-bar__inner" },
      h(
        "a",
        { class: "brand", href: "#proyectos", "aria-label": `${brand.productName}: proyectos` },
        h("span", { class: "brand__logo" }, svgIcon(brand.logoSvg, "brand__logo-svg")),
        h("span", { class: "brand__name" }, brand.productName),
      ),
      h("a", { class: "btn btn--ghost btn--sm app-bar__projects", href: "#proyectos" }, svgIcon(ICONS.layers), h("span", {}, "Proyectos")),
      projectBox,
      accountHost,
    ),
  );

  // Publica el alto real (en móvil la barra ocupa dos filas).
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      const hgt = header.offsetHeight;
      if (hgt > 0) document.documentElement.style.setProperty("--header-h", `${hgt}px`);
    }).observe(header);
  }

  const paintStatus = (s: ProjectStatusId) => {
    select.value = s;
    dot.className = `status-dot status-dot--${s}`;
  };

  return {
    accountHost,
    setProject(p: AppBarProject | null) {
      projectBox.hidden = !p;
      header.classList.toggle("has-project", Boolean(p));
      if (!p) {
        save.textContent = "";
        return;
      }
      title.textContent = p.title;
      title.title = p.title;
      clientBtn.replaceChildren(svgIcon(ICONS.user), h("span", {}, p.clientName));
      clientBtn.setAttribute("aria-label", `Cliente: ${p.clientName}. Editar datos del cliente`);
      paintStatus(p.status);
    },
    setStatus: paintStatus,
    setSync(state: SyncState) {
      save.textContent = SYNC_TEXT[state];
      save.dataset.state = state;
    },
  };
}

export type AppBar = ReturnType<typeof createAppBar>;
