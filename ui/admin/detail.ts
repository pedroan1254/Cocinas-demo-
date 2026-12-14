import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { toast } from "../components/toast";
import { AdminApiError, api, type Tenant, type UsageDay } from "./api";
import { createUsageChart, usageTable, type Metric, type UsageChart } from "./chart";
import { confirmDialog, showPasswordDialog } from "./dialogs";
import { fmtBudget, fmtInt, fmtUsd, fmtWhen } from "./format";
import { errorState, loadingRegion, skeleton, statusBadge, type Ctx } from "./kit";
import { pricingPanel } from "./pricing";
import { openTenantForm } from "./tenantForm";

export function detailView(root: HTMLElement, ctx: Ctx, id: string) {
  ctx.setTitle("Ficha de tienda");
  const back = h("a", { class: "back-link", href: "#/tiendas" }, svgIcon(ICONS.arrowLeft), "Tiendas");
  const body = h("div", { class: "view-body" });
  const title = h("h1", { class: "page-title", tabindex: -1 }, "Cargando…");
  const actions = h("div", { class: "page-head__actions" });
  root.replaceChildren(back, h("div", { class: "page-head" }, title, actions), body);
  let chart: UsageChart | null = null;
  let metric: Metric = "calls";

  async function load(focusAct?: string) {
    chart?.destroy();
    body.replaceChildren(loadingRegion("Cargando la ficha", skeleton(4), skeleton(8, "skeleton--table")));
    let tenant: Tenant;
    let usage: UsageDay[];
    try {
      [tenant, usage] = await Promise.all([api.tenant(id), api.usage(id).then((r) => r.days)]);
    } catch (e) {
      if (!ctx.current()) return;
      const notFound = e instanceof AdminApiError && e.status === 404;
      title.textContent = notFound ? "Tienda no encontrada" : "Ficha de tienda";
      actions.replaceChildren();
      body.replaceChildren(
        notFound
          ? h("div", { class: "state" }, h("p", { class: "state__title" }, "Esta tienda no existe o se ha eliminado"), h("a", { class: "btn btn--secondary", href: "#/tiendas" }, "Volver a las tiendas"))
          : errorState(e instanceof Error ? e.message : "Error desconocido.", () => void load()),
      );
      return;
    }
    if (!ctx.current()) return;
    paint(tenant, usage);
    if (focusAct) (actions.querySelector<HTMLElement>(`[data-act="${focusAct}"]`) ?? title).focus();
  }

  function paint(t: Tenant, usage: UsageDay[]) {
    title.textContent = t.name;
    ctx.setTitle(t.name);
    const act = (key: string, label: string, icon: string, fn: () => void, cls = "btn--secondary") =>
      h("button", { type: "button", class: `btn ${cls} btn--sm`, "data-act": key, onclick: fn }, svgIcon(icon), label);
    actions.replaceChildren(
      statusBadge(t.status),
      act("edit", "Editar", ICONS.edit, () => openTenantForm({ config: ctx.config, tenant: t, onSaved: () => void load("edit") })),
      act("password", "Restablecer contraseña", ICONS.refresh, () => resetPassword(t)),
      act(
        "status",
        t.status === "active" ? "Suspender" : "Activar",
        t.status === "active" ? ICONS.stop : ICONS.check,
        () => toggleStatus(t),
      ),
      act("delete", "Eliminar", ICONS.trash, () => remove(t), "btn--danger-quiet"),
    );

    const dl = (...items: [string, Node | string | null][]) =>
      h("dl", { class: "facts" }, ...items.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v ?? h("span", { class: "muted" }, "—")))));
    const budget = t.monthlyBudgetUsd;
    const month = t.usage.month.costUsd;
    const sec = (heading: string, ...c: Node[]) => {
      const hid = nextId("s");
      return h("section", { class: "panel", "aria-labelledby": hid }, h("h2", { id: hid, class: "panel__title" }, heading), ...c);
    };

    const dataPanel = sec(
      "Datos",
      dl(
        ["Usuario", t.user ? h("span", { class: "mono" }, t.user.username) : null],
        ["Correo de contacto", t.contactEmail ? h("a", { href: `mailto:${t.contactEmail}` }, t.contactEmail) : null],
        ["Teléfono", t.contactPhone],
        ["Último acceso", fmtWhen(t.user?.lastLoginAt ?? null)],
        ["Contraseña", t.user?.mustChangePassword ? "Pendiente de cambiar en el próximo acceso" : "Sin cambio obligatorio"],
        ["Alta", fmtWhen(t.createdAt)],
      ),
      t.notes ? h("p", { class: "notes" }, t.notes) : h("p", { class: "muted" }, "Sin notas."),
    );
    const aiPanel = sec(
      "Cuenta de IA y límites",
      dl(
        ["Clave", t.hasKey ? h("span", {}, "Configurada · ", h("span", { class: "mono" }, `****${t.aiKeyLast4 ?? ""}`)) : "Sin configurar"],
        ["Modelo", t.aiModel ? h("span", { class: "mono" }, t.aiModel) : "Predeterminado"],
        ["Diseños al día", fmtInt(t.limitDesignsDay)],
        ["Ajustes al día", fmtInt(t.limitRefinesDay)],
        ["Variantes al día", fmtInt(t.limitVariantsDay)],
        [
          "Presupuesto mensual",
          budget ? `${fmtBudget(budget)} · gastado ${fmtUsd(month)} (${Math.round((month / budget) * 100)} %)` : "Sin presupuesto",
        ],
      ),
    );

    const pr = t.projects;
    const projectsPanel = sec(
      "Proyectos de clientes",
      dl(
        ["Proyectos guardados", fmtInt(pr.total)],
        ["Borradores", fmtInt(pr.byStatus.borrador)],
        ["Presentados", fmtInt(pr.byStatus.presentado)],
        ["Aceptados", fmtInt(pr.byStatus.aceptado)],
        ["Descartados", fmtInt(pr.byStatus.descartado)],
        ["Última actividad", fmtWhen(pr.lastUpdatedAt, "Sin proyectos")],
      ),
      h("p", { class: "muted" }, "Por privacidad, el panel solo muestra recuentos: los datos de los clientes de la empresa no son visibles aquí."),
    );

    // Totales del periodo.
    const sum = (f: (d: UsageDay) => number) => usage.reduce((n, d) => n + f(d), 0);
    const totals = h(
      "dl",
      { class: "summary summary--panel" },
      ...(
        [
          ["Llamadas", fmtInt(sum((d) => d.calls))],
          ["Con error", fmtInt(sum((d) => d.failed))],
          ["Diseños / ajustes / variantes", `${fmtInt(sum((d) => d.designs))} / ${fmtInt(sum((d) => d.refines))} / ${fmtInt(sum((d) => d.variants))}`],
          ["Tokens (entrada / salida)", `${fmtInt(sum((d) => d.inputTokens))} / ${fmtInt(sum((d) => d.outputTokens))}`],
          ["Coste estimado", fmtUsd(sum((d) => d.costUsd))],
        ] as const
      ).map(([k, v]) => h("div", { class: "summary__item" }, h("dt", {}, k), h("dd", { class: "num" }, v))),
    );

    chart = createUsageChart(usage, metric);
    const radio = (value: Metric, label: string) => {
      const rid = nextId("m");
      const input = h("input", { type: "radio", name: "metric", id: rid, value, checked: metric === value });
      input.addEventListener("change", () => {
        metric = value;
        chart?.setMetric(value);
      });
      return h("span", { class: "seg__opt" }, input, h("label", { for: rid }, label));
    };
    const usagePanel = sec(
      "Uso de los últimos 30 días",
      totals,
      h("div", { class: "chart-head" }, h("p", { class: "muted" }, "Por día (UTC)"), h("div", { class: "seg", role: "radiogroup", "aria-label": "Magnitud del gráfico" }, radio("calls", "Llamadas"), radio("cost", "Coste"))),
      chart.el,
      h("details", { class: "details" }, h("summary", {}, "Ver los datos en tabla"), h("div", { class: "table-wrap table-wrap--scroll", tabindex: 0, role: "region", "aria-label": "Tabla del uso diario" }, usageTable(usage))),
    );

    body.replaceChildren(h("div", { class: "detail-grid" }, dataPanel, aiPanel), projectsPanel, pricingPanel(t.id), usagePanel);
  }

  async function toggleStatus(t: Tenant) {
    const suspend = t.status === "active";
    const ok = await confirmDialog({
      title: suspend ? `Suspender ${t.name}` : `Activar ${t.name}`,
      body: suspend
        ? "La tienda no podrá iniciar sesión y se cerrarán sus sesiones abiertas. Podrás volver a activarla cuando quieras."
        : "La tienda podrá volver a iniciar sesión y usar la herramienta con sus límites actuales.",
      confirmLabel: suspend ? "Suspender" : "Activar",
      danger: suspend,
      run: async () => void (suspend ? await api.suspend(t.id) : await api.activate(t.id)),
    });
    if (ok) {
      toast(suspend ? `«${t.name}» suspendida.` : `«${t.name}» activada.`, "success");
      void load("status");
    }
  }

  async function resetPassword(t: Tenant) {
    let generated: string | undefined;
    const ok = await confirmDialog({
      title: "Restablecer contraseña",
      body: `Se generará una contraseña nueva para ${t.user?.username ?? "la tienda"}, tendrá que cambiarla en su próximo acceso y se cerrarán sus sesiones abiertas.`,
      confirmLabel: "Generar contraseña nueva",
      danger: true,
      run: async () => {
        generated = (await api.resetPassword(t.id)).generatedPassword;
      },
    });
    if (ok) {
      toast("Contraseña restablecida.", "success");
      if (generated) showPasswordDialog({ username: t.user?.username ?? "", password: generated, storeName: t.name });
      void load("password");
    }
  }

  async function remove(t: Tenant) {
    const ok = await confirmDialog({
      title: `Eliminar ${t.name}`,
      body: "Se borrarán la tienda, su acceso y su historial de uso. No se puede deshacer.",
      confirmLabel: "Eliminar tienda",
      danger: true,
      typeToConfirm: t.name,
      run: () => api.remove(t.id, t.name).then(() => undefined),
    });
    if (ok) {
      toast(`Tienda «${t.name}» eliminada.`, "success");
      ctx.go("#/tiendas");
    }
  }

  void load();
}
