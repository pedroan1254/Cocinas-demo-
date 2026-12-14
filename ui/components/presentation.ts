import { brand } from "../../config/brand";
import { COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES, type FinishOption } from "../../config/catalog";
import type { ViewPreset } from "../../renderer/viewer";
import type { KitchenDesign, Materials } from "../../schema/design";
import { formatEuros } from "../../quote";
import { h, nextId, svgIcon } from "../dom";
import { getPricing } from "../pricingContext";
import { ICONS } from "../icons";
import { floorPlanElement, floorPlanLegend } from "./floorPlan";
import { layoutPhrase } from "./labels";
import type { QuoteSnapshot } from "./quotePanel";
import type { ProjectInfo } from "../pdf/model";
import "../styles/presentation.css";

export interface PresentationCamera {
  id: ViewPreset;
  label: string;
  icon: string;
}

export interface PresentationDeps {
  getDesign: () => KitchenDesign | null;
  getQuote: () => QuoteSnapshot | null;
  getProjectInfo: () => ProjectInfo | null;
  cameras: PresentationCamera[];
  /** Estado actual del visor (la presentación lo lee tras cada cambio). */
  getState: () => { view: ViewPreset; night: boolean; open: boolean };
  setView: (p: ViewPreset) => void;
  /** `true` = iluminación de showroom («Noche»); `false` = luz de día. */
  setNight: (night: boolean) => void;
  toggleOpen: () => void;
  /** Mismo camino que la pestaña Acabados: diseño, deshacer, visor, presupuesto y guardado. */
  changeMaterials: (patch: Partial<Materials>) => void;
  /** Mueve el visor 3D al contenedor de la presentación y lo devuelve al cerrar. */
  mountViewer: (host: HTMLElement) => void;
  unmountViewer: () => void;
  announce: (msg: string) => void;
}

type SheetId = "finishes" | "plan" | "quote";

interface Choice {
  id: string;
  label: string;
}

const IDLE_MS = 4000;

export function createPresentation(deps: PresentationDeps) {
  let isOpen = false;
  let trigger: HTMLElement | null = null;
  let sheetId: SheetId | null = null;
  let idleTimer = 0;
  let leavingFs = false;
  let syncFinishes: (() => void) | null = null;
  const inerted: HTMLElement[] = [];
  const prevOverflow = { html: "" };

  /* ---------- Estructura ---------- */
  const stage = h("div", { class: "pres-stage" });
  const title = h("p", { class: "pres-id__title" });
  const sub = h("p", { class: "pres-id__sub" });
  const fsBtn = h("button", { type: "button", class: "pres-btn pres-btn--icon", "aria-label": "Pantalla completa", title: "Pantalla completa (F)", onclick: () => toggleFullscreen() }, svgIcon(ICONS.fullscreen));
  const exitBtn = h("button", { type: "button", class: "pres-btn", "aria-label": "Salir de la presentación", title: "Salir de la presentación (Esc)", onclick: () => close() }, svgIcon(ICONS.close), h("span", { class: "pres-btn__label pres-btn__label--keep" }, "Salir de la presentación"));
  fsBtn.hidden = !document.fullscreenEnabled;
  const top = h("div", { class: "pres-top" }, h("div", { class: "pres-id" }, title, sub), h("div", { class: "pres-actions" }, fsBtn, exitBtn));

  const sheetTitle = h("h2", { class: "pres-sheet__title", id: nextId("pres-sheet-title") });
  const sheetBody = h("div", { class: "pres-sheet__body" });
  const sheetClose = h("button", { type: "button", class: "pres-btn pres-btn--icon", "aria-label": "Cerrar panel", onclick: () => closeSheet(true) }, svgIcon(ICONS.close));
  const sheet = h("section", { id: nextId("pres-sheet"), class: "pres-sheet", hidden: true, tabindex: -1, "aria-labelledby": sheetTitle.id }, h("div", { class: "pres-sheet__head" }, sheetTitle, sheetClose), sheetBody);

  const camBtns = new Map<ViewPreset, HTMLButtonElement>();
  const camGroup = h("div", { class: "pres-group", role: "group", "aria-label": "Cámara" });
  for (const c of deps.cameras) {
    const b = h("button", { type: "button", class: "pres-btn pres-btn--bar", "aria-label": c.label, title: c.label, "aria-pressed": "false", onclick: () => setView(c.id) }, svgIcon(c.icon), h("span", { class: "pres-btn__label" }, c.label));
    camBtns.set(c.id, b);
    camGroup.append(b);
  }
  const nightBtn = h("button", { type: "button", class: "pres-btn pres-btn--bar", "aria-label": "Iluminación de noche", title: "Noche", "aria-pressed": "false", onclick: () => setNight(true) }, svgIcon(ICONS.moon), h("span", { class: "pres-btn__label" }, "Noche"));
  const dayBtn = h("button", { type: "button", class: "pres-btn pres-btn--bar", "aria-label": "Luz de día", title: "Día", "aria-pressed": "false", onclick: () => setNight(false) }, svgIcon(ICONS.sun), h("span", { class: "pres-btn__label" }, "Día"));
  const openLabel = h("span", { class: "pres-btn__label" }, "Abrir todo");
  const openBtn = h("button", { type: "button", class: "pres-btn pres-btn--bar", "aria-label": "Abrir todo", "aria-pressed": "false", onclick: () => toggleOpen() }, svgIcon(ICONS.door), openLabel);
  const lightGroup = h("div", { class: "pres-group", role: "group", "aria-label": "Iluminación" }, nightBtn, dayBtn);

  const sectionBtns = new Map<SheetId, HTMLButtonElement>();
  const sectionBtn = (id: SheetId, label: string, icon: string) => {
    const b = h("button", { type: "button", class: "pres-btn pres-btn--bar pres-btn--section", "aria-label": label, title: label, "aria-expanded": "false", "aria-controls": sheet.id, onclick: () => toggleSheet(id) }, svgIcon(icon), h("span", { class: "pres-btn__label pres-btn__label--keep" }, label));
    sectionBtns.set(id, b);
    return b;
  };
  const sections = h("div", { class: "pres-group", role: "group", "aria-label": "Secciones" }, sectionBtn("finishes", "Acabados", ICONS.palette), sectionBtn("plan", "Planta", ICONS.plan), sectionBtn("quote", "Presupuesto", ICONS.euro));
  const bar = h("div", { class: "pres-bar", role: "toolbar", "aria-label": "Controles de la presentación" }, camGroup, h("span", { class: "pres-sep", "aria-hidden": "true" }), lightGroup, openBtn, h("span", { class: "pres-sep", "aria-hidden": "true" }), sections);
  const notice = h("p", { class: "pres-notice" }, h("span", { "aria-hidden": "true" }, "✦ "), brand.legal.aiNotice);

  const root = h("div", { class: "pres", role: "dialog", "aria-modal": "true", "aria-label": "Presentación de la cocina", hidden: true }, stage, top, sheet, bar, notice);
  root.addEventListener("pointermove", wake);
  root.addEventListener("pointerdown", wake);
  root.addEventListener("touchstart", wake, { passive: true });
  root.addEventListener("focusin", wake);
  document.body.append(root);

  /* ---------- Estado del visor ---------- */
  function refreshState() {
    const s = deps.getState();
    camBtns.forEach((b, id) => b.setAttribute("aria-pressed", String(id === s.view)));
    nightBtn.setAttribute("aria-pressed", String(s.night));
    dayBtn.setAttribute("aria-pressed", String(!s.night));
    openBtn.setAttribute("aria-pressed", String(s.open));
    openLabel.textContent = s.open ? "Cerrar todo" : "Abrir todo";
    openBtn.setAttribute("aria-label", openLabel.textContent);
    openBtn.title = openLabel.textContent;
  }
  function setView(p: ViewPreset) {
    deps.setView(p);
    refreshState();
  }
  function setNight(night: boolean) {
    deps.setNight(night);
    refreshState();
  }
  function toggleOpen() {
    deps.toggleOpen();
    refreshState();
  }
  function cycleView(dir: 1 | -1) {
    const ids = deps.cameras.map((c) => c.id);
    const at = ids.indexOf(deps.getState().view);
    setView(ids[(at + dir + ids.length) % ids.length]!);
  }

  /* ---------- Secciones ---------- */
  function toggleSheet(id: SheetId) {
    if (sheetId === id) closeSheet(true);
    else openSheet(id);
  }

  function openSheet(id: SheetId) {
    const d = deps.getDesign();
    if (!d) return;
    sheetId = id;
    sectionBtns.forEach((b, k) => b.setAttribute("aria-expanded", String(k === id)));
    sheet.classList.toggle("pres-sheet--wide", id !== "finishes");
    sheet.dataset.kind = id;
    syncFinishes = null;
    if (id === "finishes") {
      sheetTitle.textContent = "Acabados";
      sheetBody.replaceChildren(buildFinishes());
    } else if (id === "plan") {
      sheetTitle.textContent = "Planta acotada";
      sheetBody.replaceChildren();
    } else {
      sheetTitle.textContent = "Presupuesto orientativo";
      sheetBody.replaceChildren(buildQuote());
    }
    sheet.hidden = false;
    sheet.scrollTop = 0;
    if (id === "plan") {
      const fit = Math.max(320, sheetBody.clientWidth - 8);
      sheetBody.replaceChildren(
        h("div", { class: "pres-plan" }, floorPlanElement(d, { title: `Planta acotada de tu cocina ${layoutPhrase(d.brief.layout)}`, fitWidth: fit })),
        h("details", { class: "pres-legend" }, h("summary", {}, "Leyenda de la planta"), floorPlanLegend()),
      );
    }
    sheet.classList.remove("is-in");
    void sheet.offsetWidth;
    sheet.classList.add("is-in");
    sheet.focus({ preventScroll: true });
    wake();
  }

  function closeSheet(restoreFocus: boolean) {
    if (!sheetId) return;
    const btn = sectionBtns.get(sheetId);
    sheetId = null;
    syncFinishes = null;
    sheet.hidden = true;
    sectionBtns.forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (restoreFocus) btn?.focus({ preventScroll: true });
    wake();
  }

  /* ---------- Acabados ---------- */
  function buildFinishes(): HTMLElement {
    const groups: { key: keyof Materials; legend: string; kind: "dots" | "pills"; options: Choice[]; finish?: FinishOption[] }[] = [
      { key: "front", legend: "Frente", kind: "dots", options: FRONT_FINISHES, finish: FRONT_FINISHES },
      { key: "countertop", legend: "Encimera", kind: "dots", options: COUNTERTOPS, finish: COUNTERTOPS },
      { key: "floor", legend: "Suelo", kind: "dots", options: FLOORS, finish: FLOORS },
      { key: "tile", legend: "Azulejo", kind: "dots", options: TILES, finish: TILES },
      { key: "doorStyle", legend: "Puerta", kind: "pills", options: DOOR_STYLES.map((x) => ({ id: x.id, label: x.label })) },
      { key: "handle", legend: "Tirador", kind: "pills", options: HANDLES.map((x) => ({ id: x.id, label: x.label })) },
    ];
    const refs: { key: keyof Materials; fs: HTMLFieldSetElement; current: HTMLElement; inputs: HTMLInputElement[]; options: Choice[] }[] = [];
    const wrap = h("div", { class: "pres-finishes" });
    for (const g of groups) {
      const name = nextId(`pres-${g.key}`);
      const current = h("span", { class: "pres-fs__current" });
      const inputs: HTMLInputElement[] = [];
      const items = g.options.map((o) => {
        const input = h("input", { type: "radio", name, value: o.id, class: "swatch__input pres-input" });
        input.addEventListener("change", () => {
          if (!input.checked) return;
          deps.changeMaterials({ [g.key]: o.id } as Partial<Materials>);
          syncFinishes?.();
          refreshState();
        });
        inputs.push(input);
        if (g.kind === "dots") {
          const f = g.finish!.find((x) => x.id === o.id)!;
          const chip = h("span", { class: `swatch__chip swatch__chip--${f.texture}`, "aria-hidden": "true" });
          chip.style.setProperty("--sw1", f.color);
          chip.style.setProperty("--sw2", f.color2 ?? f.color);
          return h("label", { class: "swatch pres-dot", title: o.label }, input, chip, h("span", { class: "sr-only" }, o.label));
        }
        return h("label", { class: "pres-pill" }, input, h("span", {}, o.label));
      });
      const fs = h("fieldset", { class: `pres-fs pres-fs--${g.kind}` }, h("legend", { class: "pres-fs__legend" }, g.legend, h("span", { class: "sr-only" }, ": "), current), h("div", { class: g.kind === "dots" ? "pres-dots" : "pres-pills" }, ...items));
      refs.push({ key: g.key, fs, current, inputs, options: g.options });
      wrap.append(fs);
    }
    const goleNote = h("p", { class: "pres-note", hidden: true }, "Con el perfil gola no hay tirador: la puerta se abre por el propio perfil.");
    wrap.append(goleNote);
    syncFinishes = () => {
      const m = deps.getDesign()?.materials;
      if (!m) return;
      for (const r of refs) {
        const value = String(m[r.key]);
        for (const i of r.inputs) i.checked = i.value === value;
        r.current.textContent = r.options.find((o) => o.id === value)?.label ?? "";
        if (r.key === "handle") r.fs.disabled = m.doorStyle === "gola";
      }
      goleNote.hidden = m.doorStyle !== "gola";
    };
    syncFinishes();
    return wrap;
  }

  /* ---------- Presupuesto ---------- */
  function buildQuote(): HTMLElement {
    const snap = deps.getQuote();
    if (!snap) return h("p", { class: "pres-note" }, "El presupuesto no está disponible todavía.");
    const q = snap.quote;
    const rate = Math.round(q.vatRate * 100);
    return h(
      "div",
      { class: "pres-quote" },
      h(
        "div",
        { class: "pres-quote__hero" },
        h("p", { class: "pres-quote__total" }, formatEuros(q.total)),
        h("p", { class: "pres-quote__vat" }, `IVA (${rate} %) incluido`),
        h("p", { class: "pres-quote__range" }, `Entre ${formatEuros(q.rangeMin)} y ${formatEuros(q.rangeMax)}`),
      ),
      q.lines.length
        ? h(
            "ul",
            { class: "pres-quote__lines", role: "list" },
            ...q.lines.map((l) =>
              h("li", { class: "pres-quote__line" }, h("span", { class: "pres-quote__text" }, h("span", { class: "pres-quote__label" }, l.label), l.detail ? h("span", { class: "pres-quote__detail" }, l.detail) : null), h("span", { class: "pres-quote__amount" }, formatEuros(l.amount))),
            ),
          )
        : h("p", { class: "pres-note" }, "Todavía no hay muebles que valorar."),
      h(
        "dl",
        { class: "pres-quote__sums" },
        h("dt", {}, "Subtotal sin IVA"),
        h("dd", {}, formatEuros(q.subtotal)),
        h("dt", {}, `IVA (${rate} %)`),
        h("dd", {}, formatEuros(q.vat)),
        h("dt", { class: "is-total" }, "Total con IVA"),
        h("dd", { class: "is-total" }, formatEuros(q.total)),
      ),
      h("p", { class: "pres-quote__foot" }, `Presupuesto orientativo, sin valor contractual. Precios con IVA (${Math.round(getPricing().vatRate * 100)} %), sujetos a medición y revisión en tienda.`),
    );
  }

  /* ---------- Reposo de la barra ---------- */
  function wake() {
    if (!isOpen) return;
    root.classList.remove("is-idle");
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      const active = document.activeElement;
      const keyboardInBar = active instanceof HTMLElement && root.contains(active) && active.matches(":focus-visible");
      if (isOpen && !sheetId && !keyboardInBar) root.classList.add("is-idle");
    }, IDLE_MS);
  }

  /* ---------- Pantalla completa ---------- */
  function updateFsButton() {
    const on = Boolean(document.fullscreenElement);
    fsBtn.replaceChildren(svgIcon(on ? ICONS.fullscreenExit : ICONS.fullscreen));
    const label = on ? "Salir de pantalla completa" : "Pantalla completa";
    fsBtn.setAttribute("aria-label", label);
    fsBtn.title = `${label} (F)`;
  }
  function toggleFullscreen() {
    if (!document.fullscreenEnabled) return;
    if (document.fullscreenElement) {
      leavingFs = true;
      void document.exitFullscreen().catch(() => (leavingFs = false));
    } else {
      void root.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
    }
  }
  function onFullscreenChange() {
    if (!isOpen) return;
    updateFsButton();
    // Salir de pantalla completa con Esc (lo gestiona el navegador) también termina la presentación.
    if (!document.fullscreenElement && !leavingFs) close();
    leavingFs = false;
  }

  /* ---------- Teclado ---------- */
  function onKey(e: KeyboardEvent) {
    if (!isOpen) return;
    wake();
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (sheetId) closeSheet(true);
      else close();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    const tag = t?.tagName ?? "";
    const isRadio = t instanceof HTMLInputElement && t.type === "radio";
    const typing = tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !isRadio);
    if ((e.key === "f" || e.key === "F") && !typing) {
      e.preventDefault();
      toggleFullscreen();
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !typing && !isRadio) {
      // Se detiene aquí para que el visor no desplace la vista con las mismas teclas.
      e.preventDefault();
      e.stopPropagation();
      cycleView(e.key === "ArrowRight" ? 1 : -1);
    }
  }

  /* ---------- Abrir y cerrar ---------- */
  function open(from: HTMLElement | null) {
    const d = deps.getDesign();
    if (isOpen || !d) return;
    isOpen = true;
    trigger = from;
    const info = deps.getProjectInfo();
    title.textContent = info?.title?.trim() || "Tu cocina";
    const client = info?.client.name?.trim();
    sub.textContent = client ? `Para ${client}` : "";
    sub.hidden = !client;
    root.hidden = false;
    deps.mountViewer(stage);
    // Todo lo demás de la página queda inerte: ni se enfoca ni lo leen los lectores de pantalla.
    for (const el of Array.from(document.body.children)) {
      if (el !== root && el instanceof HTMLElement && !el.inert && el.tagName !== "SCRIPT") {
        el.inert = true;
        inerted.push(el);
      }
    }
    prevOverflow.html = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    refreshState();
    updateFsButton();
    if (document.fullscreenEnabled) void root.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
    camBtns.get(deps.getState().view)?.focus({ preventScroll: true });
    wake();
    deps.announce("Presentación iniciada. Pulsa Escape para salir.");
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    window.clearTimeout(idleTimer);
    root.classList.remove("is-idle");
    closeSheet(false);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    const target = trigger;
    trigger = null;
    // Al salir de pantalla completa el navegador suelta el foco (queda en BODY): se reenfoca el botón
    // cuando termina la salida (promesa o fullscreenchange) y, si no hay Fullscreen API, enseguida.
    const refocus = () => {
      if (target?.isConnected && !isOpen && document.activeElement !== target) target.focus({ preventScroll: true });
    };
    if (document.fullscreenElement) {
      document.addEventListener("fullscreenchange", () => window.setTimeout(refocus, 0), { once: true });
      void document.exitFullscreen().then(refocus, refocus);
    }
    for (const el of inerted.splice(0)) el.inert = false;
    document.documentElement.style.overflow = prevOverflow.html;
    deps.unmountViewer();
    root.hidden = true;
    refocus();
    window.requestAnimationFrame(refocus);
    deps.announce("Presentación terminada");
  }

  return {
    open,
    close,
    get isOpen() {
      return isOpen;
    },
  };
}

export type Presentation = ReturnType<typeof createPresentation>;
