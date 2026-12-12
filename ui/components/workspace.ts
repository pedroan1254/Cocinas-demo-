import { brand } from "../../config/brand";
import { COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES, findFinish } from "../../config/catalog";
import { isTall, type BaseModule, type KitchenDesign, type Materials, type WallId } from "../../schema/design";
import type { Quota } from "../api";
import { formatNumber, h, prefersReducedMotion, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { segmented, setRadioValue, swatchGroup } from "./fields";
import { layoutName, layoutPhrase } from "./labels";
import type { KitchenViewer, ViewPreset } from "../../renderer/viewer";

const MODULE_NAMES: Record<BaseModule["type"], string> = {
  "base-doors": "Bajo de puertas",
  "base-drawers": "Cajonera",
  sink: "Fregadero",
  dishwasher: "Lavavajillas",
  oven: "Horno",
  hob: "Placa",
  "hob-oven": "Placa + horno",
  corner: "Rincón",
  filler: "Relleno",
  "tall-fridge": "Nevera",
  "tall-oven": "Columna horno",
  "tall-pantry": "Despensa",
};

const WALL_TITLES: Record<WallId, string> = { A: "Pared A · fondo", B: "Pared B · derecha", C: "Pared C · frente", D: "Pared D · izquierda" };

export interface WorkspaceOptions {
  onEdit: () => void;
  onRegenerate: () => void;
  onMaterialsChange: (m: Materials) => void;
  announce: (msg: string) => void;
}

export function createWorkspace(root: HTMLElement, opts: WorkspaceOptions) {
  let design: KitchenDesign | null = null;
  let viewer: KitchenViewer | null = null;
  let viewerLoading: Promise<void> | null = null;
  let measureOn = false;

  /* ---------- Cabecera ---------- */
  // Con la landing oculta, este es el único h1 visible de la página.
  const title = h("h1", { id: "ws-title", class: "ws-bar__title", tabindex: -1 });
  const meta = h("p", { class: "ws-bar__meta" });
  const quotaEl = h("p", { class: "ws-quota" });
  const regenBtn = h("button", { type: "button", class: "btn btn--soft btn--sm", onclick: () => opts.onRegenerate() }, svgIcon(ICONS.refresh), h("span", {}, "Otra propuesta"));
  const pngBtn = h("button", { type: "button", class: "btn btn--soft btn--sm", onclick: () => downloadPng() }, svgIcon(ICONS.download), h("span", {}, "Imagen"));
  const bar = h(
    "div",
    { class: "ws-bar" },
    h("button", { type: "button", class: "btn btn--ghost btn--sm ws-bar__back", onclick: () => opts.onEdit() }, svgIcon(ICONS.edit), h("span", {}, "Editar datos")),
    h("div", { class: "ws-bar__heading" }, title, meta),
    h("div", { class: "ws-bar__actions" }, quotaEl, regenBtn, pngBtn),
  );

  /* ---------- Visor ---------- */
  const canvasHost = h("div", {
    class: "ws-canvas",
    tabindex: 0,
    role: "region",
    "aria-label": "Visor 3D. Arrastra para girar, pellizca o usa la rueda para acercar. Con el teclado, las flechas desplazan la vista.",
  });
  const skeleton = h("div", { class: "ws-skeleton", "aria-hidden": "true" }, h("div", { class: "ws-skeleton__spinner" }), h("p", {}, "Cargando la vista 3D…"));
  const fallback = h(
    "div",
    { class: "ws-fallback", hidden: true },
    h("p", { class: "ws-fallback__title" }, "Tu navegador no puede mostrar la vista 3D"),
    h("p", {}, "Prueba con una versión reciente de Chrome, Safari, Firefox o Edge. Mientras tanto, tienes el resumen del diseño en el panel."),
  );
  const measureStatus = h("p", { class: "ws-measure-status", role: "status", hidden: true });

  const viewButtons = new Map<ViewPreset, HTMLButtonElement>();
  const viewBtn = (preset: ViewPreset, label: string, icon: string) => {
    const b = h("button", { type: "button", class: "tool", "aria-pressed": preset === "perspective" ? "true" : "false", onclick: () => setView(preset) }, svgIcon(icon), h("span", { class: "tool__label" }, label));
    viewButtons.set(preset, b);
    return b;
  };
  const nightBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => toggleNight() }, svgIcon(ICONS.moon), h("span", { class: "tool__label" }, "Noche"));
  const measureBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => toggleMeasure() }, svgIcon(ICONS.ruler), h("span", { class: "tool__label" }, "Medir"));
  const openBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => toggleOpen() }, svgIcon(ICONS.door), h("span", { class: "tool__label" }, "Abrir todo"));
  const toolbar = h(
    "div",
    { class: "ws-toolbar", role: "toolbar", "aria-label": "Herramientas del visor" },
    h("div", { class: "ws-toolbar__group", role: "group", "aria-label": "Vista" }, viewBtn("perspective", "3D", ICONS.cube), viewBtn("front", "Frontal", ICONS.front), viewBtn("top", "Planta", ICONS.top)),
    h("div", { class: "ws-toolbar__group" }, nightBtn, measureBtn, openBtn),
  );
  const hint = h("p", { class: "ws-hint" }, "Arrastra para girar · Toca puertas y cajones para abrirlos");
  const stage = h("div", { class: "ws-stage" }, canvasHost, skeleton, fallback, measureStatus, hint, toolbar);

  /* ---------- Panel lateral ---------- */
  const tabs: { id: string; label: string; panel: HTMLElement; btn?: HTMLButtonElement }[] = [
    { id: "ws-tab-design", label: "Diseño", panel: h("div", { class: "ws-tabpanel" }) },
    { id: "ws-tab-finishes", label: "Acabados", panel: h("div", { class: "ws-tabpanel" }) },
  ];
  const tablist = h("div", { class: "ws-tabs", role: "tablist", "aria-label": "Panel del diseño" });
  tabs.forEach((t, i) => {
    t.btn = h(
      "button",
      { type: "button", role: "tab", id: t.id, class: "ws-tab", "aria-controls": `${t.id}-panel`, "aria-selected": i === 0 ? "true" : "false", tabindex: i === 0 ? 0 : -1, onclick: () => selectTab(i) },
      t.label,
    );
    t.btn.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const j = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      selectTab(j);
      tabs[j]!.btn!.focus();
    });
    t.panel.id = `${t.id}-panel`;
    t.panel.setAttribute("role", "tabpanel");
    t.panel.setAttribute("aria-labelledby", t.id);
    t.panel.tabIndex = 0;
    t.panel.hidden = i !== 0;
    tablist.append(t.btn);
  });
  function selectTab(i: number) {
    tabs.forEach((t, k) => {
      t.btn!.setAttribute("aria-selected", String(k === i));
      t.btn!.tabIndex = k === i ? 0 : -1;
      t.panel.hidden = k !== i;
    });
  }
  const panel = h("aside", { class: "ws-panel", "aria-label": "Detalles del diseño" }, tablist, ...tabs.map((t) => t.panel));

  root.replaceChildren(
    h("div", { class: "ws-inner" }, bar, h("div", { class: "ws-main" }, stage, panel), h("p", { class: "ai-notice ai-notice--ws" }, h("span", { "aria-hidden": "true" }, "✦ "), brand.legal.aiNotice)),
  );

  /* ---------- Contenido del panel ---------- */
  function renderDesignTab(d: KitchenDesign) {
    const warnings = [...new Set([...d.notes.warnings, ...d.issues.map((i) => i.message)])];
    const errorsCount = d.issues.filter((i) => i.severity === "error").length;
    const runs = d.runs;
    const counterCm =
      runs.reduce((acc, r) => acc + r.modules.filter((m) => !isTall(m.type)).reduce((a, m) => a + m.width, 0), 0) + (d.island?.length ?? 0);
    const bases = [...runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
    const facts: [string, string][] = [
      ["Distribución", layoutName(d.brief.layout)],
      ["Estancia", `${d.room.length} × ${d.room.width} × ${d.room.height} cm`],
      ["Encimera", `${formatNumber(counterCm / 100, 2)} m lineales`],
      ["Muebles bajos", String(bases.filter((m) => !isTall(m.type) && m.type !== "filler").length)],
      ["Columnas", String(bases.filter((m) => isTall(m.type)).length)],
      ["Muebles altos", String(d.uppers.length)],
    ];
    if (d.island) facts.push([d.island.kind === "island" ? "Isla" : "Península", `${d.island.length} × ${d.island.depth} cm · ${d.island.stools} taburetes`]);
    facts.push(["Iluminación", lightingText(d)]);

    const runBlocks = runs.map((r) =>
      h(
        "div",
        { class: "run" },
        h("p", { class: "run__title" }, WALL_TITLES[r.wall], h("span", { class: "run__span" }, ` · ${r.end - r.start} cm`)),
        h(
          "ol",
          { class: "run__modules", role: "list" },
          ...r.modules.map((m) => {
            const li = h("li", { class: `mod mod--${m.type}` }, h("span", { class: "mod__name" }, MODULE_NAMES[m.type]), h("span", { class: "mod__w" }, `${m.width}`));
            li.style.flexGrow = String(m.width);
            li.title = `${MODULE_NAMES[m.type]}, ${m.width} cm`;
            return li;
          }),
        ),
      ),
    );
    if (d.island) {
      runBlocks.push(
        h(
          "div",
          { class: "run" },
          h("p", { class: "run__title" }, d.island.kind === "island" ? "Isla" : "Península", h("span", { class: "run__span" }, ` · ${d.island.length} cm`)),
          h(
            "ol",
            { class: "run__modules", role: "list" },
            ...d.island.modules.map((m) => {
              const li = h("li", { class: `mod mod--${m.type}` }, h("span", { class: "mod__name" }, MODULE_NAMES[m.type]), h("span", { class: "mod__w" }, `${m.width}`));
              li.style.flexGrow = String(m.width);
              return li;
            }),
          ),
        ),
      );
    }

    tabs[0]!.panel.replaceChildren(
      h(
        "div",
        { class: "nova-card" },
        h("div", { class: "nova-card__head" }, h("span", { class: "nova-avatar", "aria-hidden": "true" }, brand.assistant.name.charAt(0)), h("p", { class: "nova-card__name" }, brand.assistant.name, h("small", {}, "Diseñadora con IA"))),
        h("p", { class: "nova-card__text" }, d.notes.summary || "Aquí tienes una propuesta para tu cocina."),
      ),
      warnings.length
        ? h(
            "div",
            { class: `notice-box${errorsCount ? " notice-box--error" : ""}` },
            h("p", { class: "notice-box__title" }, svgIcon(ICONS.alert), errorsCount ? "Revisa estos puntos con un profesional" : "A tener en cuenta"),
            h("ul", {}, ...warnings.map((w) => h("li", {}, w))),
          )
        : h("p", { class: "ok-box" }, svgIcon(ICONS.check), "Cumple todas las reglas de medidas y ergonomía que comprobamos."),
      h("h2", { class: "panel-title" }, "Resumen"),
      h("dl", { class: "facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("h2", { class: "panel-title" }, "Composición (cm)"),
      ...runBlocks,
    );
  }

  let handleField: HTMLFieldSetElement | null = null;
  function renderFinishesTab(d: KitchenDesign) {
    const m = d.materials;
    const update = (patch: Partial<Materials>) => {
      if (!design) return;
      const next = { ...design.materials, ...patch };
      if (next.doorStyle === "gola") next.handle = "sin-tirador";
      else if (patch.doorStyle && next.handle === "sin-tirador") next.handle = "barra-negra";
      design = { ...design, materials: next };
      if (handleField) {
        setRadioValue(handleField, next.handle);
        handleField.disabled = next.doorStyle === "gola";
      }
      viewer?.setMaterials(next);
      opts.onMaterialsChange(next);
    };
    handleField = segmented({
      legend: "Tirador",
      name: "ws-handle",
      path: "materials.handle",
      value: m.handle,
      options: HANDLES.map((x) => ({ value: x.id, label: x.label })),
      onChange: (v) => update({ handle: v }),
    });
    handleField.classList.add("segmented--wrap", "segmented--compact");
    handleField.disabled = m.doorStyle === "gola";
    const doorField = segmented({
      legend: "Tipo de puerta",
      name: "ws-door",
      path: "materials.doorStyle",
      value: m.doorStyle,
      options: DOOR_STYLES.map((x) => ({ value: x.id, label: x.label })),
      onChange: (v) => update({ doorStyle: v }),
    });
    doorField.classList.add("segmented--compact");
    tabs[1]!.panel.replaceChildren(
      h("p", { class: "panel-lead" }, "Los cambios se ven al instante y no gastan diseños."),
      swatchGroup({ legend: "Frentes", name: "ws-front", path: "materials.front", value: m.front, options: FRONT_FINISHES, size: "sm", onChange: (v) => update({ front: v }) }),
      doorField,
      handleField,
      swatchGroup({ legend: "Encimera", name: "ws-counter", path: "materials.countertop", value: m.countertop, options: COUNTERTOPS, size: "sm", onChange: (v) => update({ countertop: v }) }),
      swatchGroup({ legend: "Suelo", name: "ws-floor", path: "materials.floor", value: m.floor, options: FLOORS, size: "sm", onChange: (v) => update({ floor: v }) }),
      swatchGroup({ legend: "Frente de azulejo", name: "ws-tile", path: "materials.tile", value: m.tile, options: TILES, size: "sm", onChange: (v) => update({ tile: v }) }),
    );
  }

  /* ---------- Visor: carga diferida ---------- */
  async function ensureViewer() {
    if (viewer) return;
    if (!viewerLoading) {
      viewerLoading = (async () => {
        const mod = await import("../../renderer/viewer");
        if (!mod.KitchenViewer.isSupported()) throw new Error("webgl");
        viewer = new mod.KitchenViewer(canvasHost, {
          reducedMotion: prefersReducedMotion(),
          announce: opts.announce,
          onMeasure: (cm, points) => {
            if (!measureOn) return;
            measureStatus.textContent =
              cm != null ? `Distancia: ${cm} cm. Toca otro punto para medir de nuevo.` : points === 1 ? "Ahora toca el segundo punto." : "Toca el primer punto que quieras medir.";
          },
        });
      })();
    }
    await viewerLoading;
  }

  function setView(p: ViewPreset) {
    viewer?.setView(p);
    viewButtons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === p)));
    opts.announce(p === "top" ? "Vista en planta" : p === "front" ? "Vista frontal" : "Vista 3D");
  }

  function toggleNight() {
    if (!viewer) return;
    const on = !viewer.isNight;
    viewer.setNight(on);
    nightBtn.setAttribute("aria-pressed", String(on));
    nightBtn.replaceChildren(svgIcon(on ? ICONS.sun : ICONS.moon), h("span", { class: "tool__label" }, on ? "Día" : "Noche"));
    opts.announce(on ? "Iluminación de noche" : "Iluminación de día");
  }

  function toggleMeasure(force?: boolean) {
    if (!viewer) return;
    measureOn = force ?? !measureOn;
    viewer.setMeasureMode(measureOn);
    measureBtn.setAttribute("aria-pressed", String(measureOn));
    measureStatus.hidden = !measureOn;
    hint.hidden = measureOn;
    if (measureOn) measureStatus.textContent = "Toca el primer punto que quieras medir.";
  }

  function toggleOpen() {
    if (!viewer) return;
    const open = viewer.toggleAll();
    openBtn.setAttribute("aria-pressed", String(open));
    openBtn.querySelector(".tool__label")!.textContent = open ? "Cerrar todo" : "Abrir todo";
  }

  function downloadPng() {
    if (!viewer || !design) return;
    const a = document.createElement("a");
    a.href = viewer.toDataURL();
    a.download = `${brand.fileSlug}-cocina-${design.brief.layout}-${design.room.length}x${design.room.width}.png`;
    document.body.append(a);
    a.click();
    a.remove();
  }

  return {
    async show(d: KitchenDesign, quota: Quota | null) {
      design = d;
      title.textContent = `Tu cocina ${layoutPhrase(d.brief.layout)}`;
      meta.textContent = `${d.room.length} × ${d.room.width} cm · ${findFinish(FRONT_FINISHES, d.materials.front).label} · ${findFinish(COUNTERTOPS, d.materials.countertop).label}`;
      this.setQuota(quota);
      renderDesignTab(d);
      renderFinishesTab(d);
      skeleton.hidden = false;
      fallback.hidden = true;
      try {
        await ensureViewer();
        viewer!.setDesign(d);
        viewButtons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === "perspective")));
        openBtn.setAttribute("aria-pressed", "false");
        openBtn.querySelector(".tool__label")!.textContent = "Abrir todo";
        if (measureOn) toggleMeasure(false);
        toolbar.hidden = false;
        pngBtn.disabled = false;
      } catch {
        fallback.hidden = false;
        toolbar.hidden = true;
        hint.hidden = true;
        pngBtn.disabled = true;
      } finally {
        skeleton.hidden = true;
      }
    },
    setQuota(q: Quota | null) {
      quotaEl.textContent = q ? `${q.remaining} de ${q.limit} diseños hoy` : "";
      regenBtn.disabled = q != null && q.remaining <= 0;
    },
    focusTitle() {
      title.focus({ preventScroll: true });
    },
    resize() {
      viewer?.resize();
    },
  };
}

function lightingText(d: KitchenDesign) {
  const parts: string[] = [];
  if (d.lighting.underCabinetLed) parts.push("LED bajo muebles");
  if (d.lighting.pendants) parts.push(`${d.lighting.pendants} colgantes`);
  if (d.lighting.spots) parts.push(`${d.lighting.spots} focos`);
  return parts.join(" · ") || "General";
}

export type Workspace = ReturnType<typeof createWorkspace>;
