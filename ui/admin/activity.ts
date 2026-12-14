import { h } from "../dom";
import { api, type AuditItem, type Tenant } from "./api";
import { fmtWhen } from "./format";
import { emptyState, errorState, loadingRegion, pageHead, skeleton, type Ctx } from "./kit";

const ACTIONS: Record<string, string> = {
  "admin.login": "Inició sesión",
  "admin.logout": "Cerró sesión",
  "tenant.create": "Creó la tienda",
  "tenant.update": "Editó los datos de la tienda",
  "tenant.delete": "Eliminó la tienda",
  "tenant.password_reset": "Restableció la contraseña de",
  "tenant.suspend": "Suspendió la tienda",
  "tenant.activate": "Activó la tienda",
  "tenant.key_set": "Guardó la clave de la cuenta de IA de",
  "tenant.key_remove": "Quitó la clave de la cuenta de IA de",
  "tenant.pricing_set": "Cambió los precios de",
  "tenant.pricing_reset": "Devolvió a los valores por defecto los precios de",
  "tenant.key_test": "Probó la conexión de la cuenta de IA de",
};

export const actionText = (a: string) => ACTIONS[a] ?? a;

export function activityView(root: HTMLElement, ctx: Ctx) {
  ctx.setTitle("Actividad");
  const body = h("div", { class: "view-body" });
  root.replaceChildren(pageHead("Actividad"), body);

  async function load() {
    body.replaceChildren(loadingRegion("Cargando la actividad", skeleton(8, "skeleton--table")));
    let items: AuditItem[];
    let tenants: Tenant[] = [];
    try {
      [items, tenants] = await Promise.all([api.audit(), api.tenants().catch(() => [] as Tenant[])]);
    } catch (e) {
      if (!ctx.current()) return;
      body.replaceChildren(errorState(e instanceof Error ? e.message : "Error desconocido.", () => void load()));
      return;
    }
    if (!ctx.current()) return;
    if (!items.length) {
      body.replaceChildren(emptyState("Aún no hay actividad", "Aquí aparecerán los accesos y cambios que hagáis en el panel."));
      return;
    }
    const byId = new Map(tenants.map((t) => [t.id, t]));
    const target = (raw: string | null) => {
      if (!raw) return "—";
      const m = /^tenant:([^\s]+)(?: \((.*)\))?$/.exec(raw);
      if (!m) return raw;
      const t = byId.get(m[1]!);
      if (t) return h("a", { class: "link-strong", href: `#/tiendas/${encodeURIComponent(t.id)}` }, t.name);
      return m[2] ? `${m[2]} (eliminada)` : "Tienda eliminada";
    };
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "table table--stack" },
          h("caption", { class: "sr-only" }, "Últimas acciones del equipo de administración, de la más reciente a la más antigua"),
          h("thead", {}, h("tr", {}, ...["Fecha", "Administrador", "Acción", "Objetivo"].map((t) => h("th", { scope: "col" }, t)))),
          h(
            "tbody",
            {},
            ...items.map((i) =>
              h(
                "tr",
                {},
                h("th", { scope: "row", class: "cell-when", "data-label": "Fecha" }, fmtWhen(i.at)),
                h("td", { "data-label": "Administrador" }, i.adminEmail ?? "—"),
                h("td", { "data-label": "Acción" }, actionText(i.action)),
                h("td", { "data-label": "Objetivo" }, target(i.target)),
              ),
            ),
          ),
        ),
      ),
    );
  }
  void load();
}
