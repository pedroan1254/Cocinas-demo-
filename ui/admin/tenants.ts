import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { api, type Tenant } from "./api";
import { fmtBudget, fmtInt, fmtUsd, fmtWhen } from "./format";
import { emptyState, errorState, loadingRegion, pageHead, skeleton, statusBadge, type Ctx } from "./kit";
import { openTenantForm } from "./tenantForm";

let query = "";
let statusFilter: "all" | Tenant["status"] = "all";

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function tenantsView(root: HTMLElement, ctx: Ctx) {
  ctx.setTitle("Tiendas");
  const newBtn = h("button", { type: "button", class: "btn btn--primary", onclick: () => openForm() }, svgIcon(ICONS.plus), "Nueva tienda");
  const body = h("div", { class: "view-body" });
  root.replaceChildren(pageHead("Tiendas", newBtn), body);

  let tenants: Tenant[] = [];

  function openForm() {
    openTenantForm({
      config: ctx.config,
      onSaved: (t, created) => {
        if (created) void load();
        else tenants = tenants.map((x) => (x.id === t.id ? t : x));
      },
    });
  }

  async function load() {
    body.replaceChildren(
      loadingRegion("Cargando tiendas", h("div", { class: "summary summary--skeleton" }, skeleton(2), skeleton(2), skeleton(2), skeleton(2)), skeleton(6, "skeleton--table")),
    );
    try {
      tenants = await api.tenants();
    } catch (e) {
      if (!ctx.current()) return;
      body.replaceChildren(errorState(e instanceof Error ? e.message : "Error desconocido.", () => void load()));
      return;
    }
    if (!ctx.current()) return;
    paint();
  }

  function paint() {
    if (!tenants.length) {
      body.replaceChildren(
        emptyState("Aún no hay tiendas", "Crea la primera para darle acceso a la herramienta, asignarle su cuenta de IA y fijar sus límites diarios.", newBtnClone()),
      );
      return;
    }
    const active = tenants.filter((t) => t.status === "active").length;
    const suspended = tenants.length - active;
    const callsToday = tenants.reduce((n, t) => n + t.usage.today.calls, 0);
    const costMonth = tenants.reduce((n, t) => n + t.usage.month.costUsd, 0);
    const stat = (label: string, value: string, note?: string) =>
      h("div", { class: "summary__item" }, h("dt", {}, label), h("dd", { class: "num" }, value, note ? h("span", { class: "summary__note" }, note) : null));
    const summary = h(
      "dl",
      { class: "summary" },
      stat("Tiendas activas", fmtInt(active)),
      stat("Suspendidas", fmtInt(suspended)),
      stat("Llamadas de hoy", fmtInt(callsToday)),
      stat("Coste del mes (estimado)", fmtUsd(costMonth)),
    );

    const search = h("input", { id: "tn-search", class: "input", type: "search", value: query, placeholder: "Nombre o usuario", autocomplete: "off", spellcheck: false });
    const filter = h(
      "select",
      { id: "tn-status", class: "select" },
      h("option", { value: "all" }, "Todas"),
      h("option", { value: "active" }, "Activas"),
      h("option", { value: "suspended" }, "Suspendidas"),
    );
    filter.value = statusFilter;
    const count = h("p", { class: "toolbar__count", role: "status" });
    const results = h("div", { class: "results" });

    const apply = () => {
      query = search.value;
      statusFilter = filter.value as typeof statusFilter;
      const q = norm(query.trim());
      const list = tenants.filter((t) => (statusFilter === "all" || t.status === statusFilter) && (!q || norm(t.name).includes(q) || norm(t.user?.username ?? "").includes(q)));
      count.textContent = list.length === tenants.length ? `${fmtInt(list.length)} ${list.length === 1 ? "tienda" : "tiendas"}` : `${fmtInt(list.length)} de ${fmtInt(tenants.length)} tiendas`;
      if (!list.length) {
        results.replaceChildren(
          emptyState(
            "Ninguna tienda coincide",
            query.trim() ? `No hay resultados para «${query.trim()}» con este filtro.` : "No hay tiendas con ese estado.",
            h(
              "button",
              {
                type: "button",
                class: "btn btn--secondary",
                onclick: () => {
                  search.value = "";
                  filter.value = "all";
                  apply();
                  search.focus();
                },
              },
              "Quitar filtros",
            ),
          ),
        );
        return;
      }
      results.replaceChildren(table(list));
    };
    search.addEventListener("input", apply);
    filter.addEventListener("change", apply);

    body.replaceChildren(
      summary,
      h(
        "div",
        { class: "toolbar" },
        h("div", { class: "field field--inline" }, h("label", { class: "field__label", for: "tn-search" }, "Buscar"), search),
        h("div", { class: "field field--inline" }, h("label", { class: "field__label", for: "tn-status" }, "Estado"), filter),
        count,
      ),
      results,
    );
    apply();
  }

  const newBtnClone = () => h("button", { type: "button", class: "btn btn--primary", onclick: () => openForm() }, svgIcon(ICONS.plus), "Nueva tienda");

  function table(list: Tenant[]) {
    const th = (label: string, cls = "") => h("th", { scope: "col", class: cls }, label);
    return h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "table table--stack" },
        h("caption", { class: "sr-only" }, "Tiendas con su estado, cuenta de IA, uso y coste. Selecciona el nombre para abrir su ficha."),
        h("thead", {}, h("tr", {}, th("Tienda"), th("Usuario"), th("Estado"), th("Cuenta de IA"), th("Uso hoy", "num"), th("Coste del mes"), th("Último acceso"), th("Acciones", "col-actions"))),
        h("tbody", {}, ...list.map(row)),
      ),
    );
  }

  function row(t: Tenant) {
    const m = t.usage.month.costUsd;
    const budget = t.monthlyBudgetUsd;
    const pct = budget ? m / budget : 0;
    const costCell = h(
      "div",
      { class: "cost" },
      h("span", { class: "tnum" }, fmtUsd(m), budget ? h("span", { class: "cost__of" }, ` de ${fmtBudget(budget)}`) : null),
      budget
        ? h(
            "span",
            { class: `bar ${pct >= 1 ? "bar--over" : pct >= 0.8 ? "bar--warn" : ""}`, "aria-hidden": "true" },
            h("span", { class: "bar__fill", style: `width:${Math.min(100, pct * 100).toFixed(1)}%` }),
          )
        : null,
      budget ? h("span", { class: "cost__pct" }, pct >= 1 ? `Presupuesto superado (${Math.round(pct * 100)} %)` : `${Math.round(pct * 100)} % del presupuesto`) : null,
    );
    const cell = (label: string, ...c: (Node | string | null)[]) => h("td", { "data-label": label }, ...c);
    const tr = h(
      "tr",
      { class: "is-clickable" },
      h("th", { scope: "row", class: "cell-name" }, h("a", { class: "link-strong", href: `#/tiendas/${encodeURIComponent(t.id)}` }, t.name)),
      cell("Usuario", t.user ? h("span", { class: "mono" }, t.user.username) : "—"),
      cell("Estado", statusBadge(t.status)),
      cell("Cuenta de IA", t.hasKey ? h("span", { class: "ai ai--ok" }, svgIcon(ICONS.check), h("span", { class: "mono" }, `****${t.aiKeyLast4 ?? ""}`)) : h("span", { class: "ai ai--none" }, "Sin configurar")),
      h(
        "td",
        { "data-label": "Uso hoy", class: "num" },
        fmtInt(t.usage.today.calls),
        t.usage.today.failed ? h("span", { class: "cost__pct cost__pct--bad" }, ` (${fmtInt(t.usage.today.failed)} con error)`) : null,
      ),
      cell("Coste del mes", costCell),
      cell("Último acceso", fmtWhen(t.user?.lastLoginAt ?? null)),
      h(
        "td",
        { class: "col-actions", "data-label": "Acciones" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn--quiet btn--sm",
            "aria-label": `Editar ${t.name}`,
            onclick: (e: Event) => {
              e.stopPropagation();
              openTenantForm({
                config: ctx.config,
                tenant: t,
                onSaved: (saved) => {
                  tenants = tenants.map((x) => (x.id === saved.id ? saved : x));
                  paint();
                },
              });
            },
          },
          svgIcon(ICONS.edit),
          "Editar",
        ),
      ),
    );
    tr.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a,button,input,select")) return;
      ctx.go(`#/tiendas/${encodeURIComponent(t.id)}`);
    });
    return tr;
  }

  void load();
}
