import { COUNTERTOPS, DOOR_STYLES, FRONT_FINISHES, HANDLES } from "../../config/catalog";
import { APPLIANCE_KEYS } from "../../config/pricing";
import { APPLIANCE_LABELS } from "../../quote";
import { h, nextId } from "../dom";
import { toast } from "../components/toast";
import { AdminApiError, api, type PricingTree, type TenantPricing } from "./api";
import { confirmDialog, setBusy } from "./dialogs";
import { errorState, loadingRegion, skeleton } from "./kit";

type Unit = "€" | "€/m²" | "€/ml" | "€/cm" | "€/ud" | "%" | "×";

interface Spec {
  /** Ruta en el árbol de precios, p. ej. «fronts.finish.nogal». */
  path: string;
  label: string;
  unit: Unit;
}

interface Group {
  id: string;
  title: string;
  hint?: string;
  specs: Spec[];
}

const s = (path: string, label: string, unit: Unit): Spec => ({ path, label, unit });

const GROUPS: Group[] = [
  {
    id: "general",
    title: "Generales",
    specs: [
      s("vatRate", "IVA", "%"),
      s("installRate", "Montaje (sobre muebles, frentes y encimera)", "%"),
      s("transport", "Transporte", "€"),
      s("rangeMargin", "Margen de la horquilla «desde–hasta»", "%"),
    ],
  },
  {
    id: "frentes",
    title: "Frentes",
    hint: "Los multiplicadores se aplican sobre el precio por m² (1 = sin cambio).",
    specs: [
      s("fronts.perM2", "Frentes, precio base", "€/m²"),
      ...FRONT_FINISHES.map((f) => s(`fronts.finish.${f.id}`, `Acabado: ${f.label}`, "×")),
      ...DOOR_STYLES.map((d) => s(`fronts.doorStyle.${d.id}`, `Puerta: ${d.label}`, "×")),
      ...HANDLES.map((x) => s(`handlePerFront.${x.id}`, `Tirador: ${x.label}`, "€/ud")),
    ],
  },
  {
    id: "encimeras",
    title: "Encimeras",
    specs: [
      ...COUNTERTOPS.map((c) => s(`countertop.perMl.${c.id}`, c.label, "€/ml")),
      s("countertop.defaultPerMl", "Otro material", "€/ml"),
      s("countertop.extraDepthPerMlPerCm", "Suplemento por cada cm de fondo extra", "€/ml"),
    ],
  },
  {
    id: "electro",
    title: "Electrodomésticos",
    specs: APPLIANCE_KEYS.map((k) => s(`appliances.${k}`, APPLIANCE_LABELS[k], "€/ud")),
  },
  {
    id: "otros",
    title: "Otros",
    specs: [
      s("plinthPerMl", "Zócalo", "€/ml"),
      s("fillerPerCm", "Regletas y rellenos", "€/cm"),
      s("drawerExtra", "Extra por cajón", "€/ud"),
      s("golaPerMl", "Perfil gola", "€/ml"),
      s("lighting.ledPerMl", "Iluminación: tira LED", "€/ml"),
      s("lighting.spotEach", "Iluminación: foco", "€/ud"),
      s("lighting.pendantEach", "Iluminación: colgante", "€/ud"),
    ],
  },
];

const read = (tree: PricingTree | undefined, path: string): number | undefined => {
  let cur: number | PricingTree | undefined = tree;
  for (const k of path.split(".")) {
    if (typeof cur !== "object" || cur === null) return undefined;
    cur = cur[k];
  }
  return typeof cur === "number" ? cur : undefined;
};

function write(tree: PricingTree, path: string, value: number) {
  const keys = path.split(".");
  let cur = tree;
  for (const k of keys.slice(0, -1)) {
    const next = cur[k];
    cur = typeof next === "object" ? next : (cur[k] = {});
  }
  cur[keys.at(-1)!] = value;
}

/** Guardado (fracción) → mostrado (21 para 0,21), sin ruido de decimales. */
const toDisplay = (v: number, unit: Unit) => (unit === "%" ? Number((v * 100).toFixed(4)) : v);
const fromDisplay = (v: number, unit: Unit) => (unit === "%" ? Number((v / 100).toFixed(6)) : v);
const fmtNum = (v: number) => String(v).replace(".", ",");

/** Panel «Precios» de la ficha: formulario agrupado con los valores por defecto como placeholder. */
export function pricingPanel(tenantId: string): HTMLElement {
  const titleId = nextId("s");
  const panel = h("section", { class: "panel", "aria-labelledby": titleId });
  const body = h("div", {});
  panel.append(h("h2", { id: titleId, class: "panel__title" }, "Precios"), body);

  async function load() {
    body.replaceChildren(loadingRegion("Cargando los precios", skeleton(4)));
    try {
      paint(await api.pricing(tenantId));
    } catch (e) {
      body.replaceChildren(errorState(e instanceof Error ? e.message : "Error desconocido.", () => void load()));
    }
  }

  function paint(data: TenantPricing) {
    interface Row {
      spec: Spec;
      input: HTMLInputElement;
      error: HTMLElement;
      badge: HTMLElement;
      wrap: HTMLElement;
      def: number;
    }
    const rows: Row[] = [];
    const formError = h("p", { class: "form-error", role: "alert", hidden: true });

    const refreshMark = (r: Row) => {
      const raw = r.input.value.trim();
      const n = raw === "" ? NaN : Number(raw.replace(",", "."));
      const changed = Number.isFinite(n) && fromDisplay(n, r.spec.unit) !== r.def;
      r.wrap.classList.toggle("is-changed", changed);
      r.badge.hidden = !changed;
    };
    const setError = (r: Row, msg: string | null) => {
      r.error.textContent = msg ?? "";
      r.error.hidden = !msg;
      if (msg) r.input.setAttribute("aria-invalid", "true");
      else r.input.removeAttribute("aria-invalid");
    };

    const makeField = (spec: Spec): HTMLElement | null => {
      const def = read(data.defaults, spec.path);
      if (def === undefined) return null;
      const id = nextId("pr");
      const errId = `${id}-e`;
      const current = read(data.override, spec.path);
      const input = h("input", {
        id,
        class: "input price__input",
        type: "text",
        inputmode: "decimal",
        autocomplete: "off",
        spellcheck: false,
        name: spec.path,
        value: current === undefined ? "" : fmtNum(toDisplay(current, spec.unit)),
        placeholder: fmtNum(toDisplay(def, spec.unit)),
        "aria-describedby": errId,
      });
      const error = h("p", { id: errId, class: "field__error", hidden: true });
      const badge = h("span", { class: "price__badge", hidden: true }, "Modificado");
      const wrap = h(
        "div",
        { class: "field price" },
        h("label", { class: "field__label", for: id }, spec.label, badge),
        h("div", { class: "price__box" }, input, h("span", { class: "price__unit", "aria-hidden": "true" }, spec.unit)),
        error,
      );
      const row: Row = { spec, input, error, badge, wrap, def };
      rows.push(row);
      input.addEventListener("input", () => {
        setError(row, null);
        refreshMark(row);
      });
      refreshMark(row);
      return wrap;
    };

    const groups = GROUPS.map((g) => {
      const gid = nextId("pg");
      return h(
        "fieldset",
        { class: "price-group", "aria-describedby": g.hint ? gid : undefined },
        h("legend", { class: "price-group__title" }, g.title),
        g.hint ? h("p", { id: gid, class: "field__hint" }, g.hint) : null,
        h("div", { class: "price-grid" }, ...g.specs.map(makeField)),
      );
    });

    /** Lee el formulario; devuelve null si hay errores (y los marca junto a cada campo). */
    const collect = (): PricingTree | null => {
      const out: PricingTree = {};
      let first: Row | null = null;
      for (const r of rows) {
        const raw = r.input.value.trim();
        if (raw === "") continue;
        const n = Number(raw.replace(",", "."));
        let msg: string | null = null;
        if (!Number.isFinite(n)) msg = "Debe ser un número.";
        else if (n < 0) msg = "No puede ser negativo.";
        else if (r.spec.unit === "%" && n > 100) msg = "No puede superar el 100 %.";
        if (msg) {
          setError(r, msg);
          first ??= r;
          continue;
        }
        const value = fromDisplay(n, r.spec.unit);
        if (value !== r.def) write(out, r.spec.path, value);
      }
      if (first) {
        first.input.focus();
        return null;
      }
      return out;
    };

    const save = h("button", { type: "submit", class: "btn btn--primary" }, "Guardar precios");
    const reset = h("button", { type: "button", class: "btn btn--quiet" }, "Volver a los valores por defecto");
    reset.disabled = Object.keys(data.override).length === 0;

    const form = h(
      "form",
      {
        class: "price-form",
        novalidate: true,
        onsubmit: async (e: Event) => {
          e.preventDefault();
          formError.hidden = true;
          const override = collect();
          if (!override) return;
          setBusy(save, true);
          try {
            const saved = await api.setPricing(tenantId, override);
            toast("Precios guardados.", "success");
            paint(saved);
            (body.querySelector<HTMLElement>("button[type=submit]") ?? panel).focus();
          } catch (ex) {
            setBusy(save, false);
            if (ex instanceof AdminApiError && ex.fields.length) {
              for (const f of ex.fields) {
                const r = rows.find((x) => x.spec.path === f.path);
                if (r) setError(r, f.message);
              }
              rows.find((r) => !r.error.hidden)?.input.focus();
            }
            formError.textContent = ex instanceof Error ? ex.message : "No se pudieron guardar los precios.";
            formError.hidden = false;
          }
        },
      },
      h(
        "p",
        { class: "muted price-form__lead" },
        "Deja un campo vacío para usar el valor por defecto (aparece en gris). Solo se guardan los valores que cambies. Los diseñadores de la tienda los usan en sus presupuestos.",
      ),
      ...groups,
      formError,
      h("div", { class: "price-form__actions" }, save, reset),
    );

    reset.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: "Volver a los valores por defecto",
        body: "Se borrarán todos los precios personalizados de esta tienda y volverá a usar los valores por defecto. No se puede deshacer.",
        confirmLabel: "Volver a los valores por defecto",
        danger: true,
        run: async () => {
          paint(await api.resetPricing(tenantId));
        },
      });
      if (ok) {
        toast("Precios restablecidos.", "success");
        body.querySelector<HTMLElement>("input")?.focus();
      }
    });

    body.replaceChildren(form);
  }

  void load();
  return panel;
}
