import { brand } from "../../config/brand";
import { COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES, findFinish } from "../../config/catalog";
import type { BaseModule, KitchenDesign, Materials, WallId } from "../../schema/design";
import floorplanCss from "../styles/floorplan.css?inline";
import { requestRefine, type QuotaInfo, type RefineResult } from "../api";
import { formatNumber, h, prefersReducedMotion, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { createEditor } from "../editor";
import { createExportMenu } from "./exportMenu";
import { createChat, type ChatMessage } from "./chat";
import { segmented, setRadioValue, swatchGroup } from "./fields";
import { floorPlanElement, floorPlanLegend, floorPlanSvg } from "./floorPlan";
import { createHistory } from "./history";
import { createCutListPanel } from "./cutListPanel";
import { layoutName, layoutPhrase } from "./labels";
import { designStats } from "./stats";
import { toast } from "./toast";
import { createPresentation } from "./presentation";
import { createProposalDialog, type ProposalOptions } from "./proposalDialog";
import { createVariantsDialog } from "./variants";
import { designFileName, type ProjectInfo } from "../pdf/model";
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

export type DesignChangeSource = "refine" | "variant" | "undo" | "redo" | "materials" | "edit";
/** "new": diseño del formulario (reinicia deshacer y chat). "regenerate": otra propuesta (apila deshacer). "restore": volver a mostrar. */
export type ShowMode = "new" | "regenerate" | "restore";

export interface WorkspaceOptions {
  onEdit: () => void;
  onRegenerate: () => void;
  /** Cualquier cambio del diseño mostrado (ajuste, variante, deshacer, rehacer, acabados). */
  onDesignChange: (design: KitchenDesign, source: DesignChangeSource) => void;
  onChatChange: (messages: ChatMessage[]) => void;
  onQuotaChange: (q: QuotaInfo) => void;
  announce: (msg: string) => void;
  /** Título y datos del cliente del proyecto abierto (null o ausente: «Tu cocina» y sin cliente). */
  getProjectInfo?: () => ProjectInfo | null;
}

export function createWorkspace(root: HTMLElement, opts: WorkspaceOptions) {
  let design: KitchenDesign | null = null;
  let quota: QuotaInfo | null = null;
  let viewer: KitchenViewer | null = null;
  let viewerLoading: Promise<void> | null = null;
  let measureOn = false;
  let mode: "3d" | "plan" = "3d";
  /** Contador de cambios del diseño: permite saber si un «Deshacer» del chat sigue vigente. */
  let rev = 0;
  let chatBusy = false;
  let viewerOk = false;
  let currentView: ViewPreset = "perspective";
  const history = createHistory<KitchenDesign>(10);

  /* ---------- Cabecera ---------- */
  // Con la landing oculta, este es el único h1 visible de la página.
  const title = h("h1", { id: "ws-title", class: "ws-bar__title", tabindex: -1 });
  const meta = h("p", { class: "ws-bar__meta" });
  const quotaEl = h("p", { class: "ws-quota" });
  const variantsNoteId = "ws-variants-note";
  const variantsNote = h("p", { id: variantsNoteId, class: "ws-quota ws-quota--warn", hidden: true }, "Variantes de hoy agotadas");
  const actionBtn = (icon: string, label: string, onclick: () => void, cls = "btn btn--quiet btn--sm") =>
    h("button", { type: "button", class: cls, onclick }, svgIcon(icon), h("span", { class: "ws-bar__label" }, label));
  const undoBtn = h("button", { type: "button", class: "btn btn--quiet btn--sm ws-bar__hist", "aria-label": "Deshacer", title: "Deshacer (Ctrl+Z)", disabled: true, onclick: () => undo() }, svgIcon(ICONS.undo), h("span", { class: "ws-bar__label" }, "Deshacer"));
  const redoBtn = h("button", { type: "button", class: "btn btn--quiet btn--sm ws-bar__hist", "aria-label": "Rehacer", title: "Rehacer (Ctrl+Mayús+Z)", disabled: true, onclick: () => redo() }, svgIcon(ICONS.redo), h("span", { class: "ws-bar__label" }, "Rehacer"));
  const presentBtn = h(
    "button",
    { type: "button", class: "btn btn--primary btn--sm ws-bar__present", title: "Presentar la cocina al cliente a pantalla completa", disabled: true, onclick: () => openPresentation() },
    svgIcon(ICONS.present),
    h("span", { class: "ws-bar__label" }, "Presentar"),
  );
  const variantsBtn = h(
    "button",
    { type: "button", class: "btn btn--quiet btn--sm", "aria-label": "Ver 3 variantes", title: "Ver 3 variantes de este diseño", onclick: () => void variantsDialog.open(quota?.variants ?? null) },
    svgIcon(ICONS.layers),
    h("span", { class: "ws-bar__label" }, "Variantes"),
  );
  const regenBtn = actionBtn(ICONS.refresh, "Otra propuesta", () => opts.onRegenerate());
  // Salidas del diseño en un único menú. La imagen sale del visor 3D; el plano y la impresión, de la planta.
  const exportMenu = createExportMenu([
    { id: "png", label: "Imagen de la vista 3D (PNG)", icon: ICONS.download, run: () => downloadPng() },
    { id: "svg", label: "Plano acotado (SVG)", icon: ICONS.plan, run: () => downloadSvg() },
    { id: "print", label: "Imprimir plano", icon: ICONS.printer, run: () => printPlan() },
    { id: "proposal", label: "Propuesta para el cliente (PDF)", icon: ICONS.file, run: () => proposalDialog.open() },
    { id: "json", label: "Diseño (JSON)", icon: ICONS.braces, run: () => downloadJson() },
  ]);
  const bar = h(
    "div",
    { class: "ws-bar" },
    h("button", { type: "button", class: "btn btn--quiet btn--sm ws-bar__back", onclick: () => opts.onEdit() }, svgIcon(ICONS.edit), h("span", {}, "Editar datos")),
    h("div", { class: "ws-bar__heading" }, title, meta),
    h(
      "div",
      { class: "ws-bar__actions" },
      h("div", { class: "ws-bar__notes" }, quotaEl, variantsNote),
      h("div", { class: "ws-bar__group", role: "group", "aria-label": "Deshacer y rehacer" }, undoBtn, redoBtn),
      variantsBtn,
      regenBtn,
      exportMenu.el,
      presentBtn,
    ),
  );

  /* ---------- Editor manual de muebles (sin IA ni servidor) ---------- */
  const editor = createEditor({
    getDesign: () => design,
    commit: (next) => {
      if (design) history.push(design);
      applyDesign(next, "edit");
    },
    onActiveChange: (on) => {
      stage.classList.toggle("is-editing", on);
      // Mientras se editan muebles, «Listo» es el primario y Presentar pasa a secundario.
      presentBtn.classList.toggle("btn--primary", !on);
      presentBtn.classList.toggle("btn--ghost", on);
      if (on) requestAnimationFrame(() => ensureTouchTargets());
      if (on && measureOn) toggleMeasure(false);
      viewer?.setSelectMode(on);
      hint.textContent = on ? "Toca un mueble para editarlo · Arrastra para girar" : defaultHint;
      placeInspector();
      if (on && !wideMQ.matches) requestAnimationFrame(() => stage.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" }));
      requestAnimationFrame(() => viewer?.resize());
    },
    onSelectionChange: (id) => {
      viewer?.highlight(id);
      if (id && wideMQ.matches && editor.active && tabs[editTabIndex]!.panel.hidden) selectTab(editTabIndex);
    },
    announce: opts.announce,
  });

  /* ---------- Escenario: barra de vista, visor 3D y planta ---------- */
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
    h("p", {}, "Prueba con una versión reciente de Chrome, Safari, Firefox o Edge. Mientras tanto, tienes la planta acotada y el resumen del diseño."),
  );
  const measureStatus = h("p", { class: "ws-measure-status", role: "status", hidden: true });

  const viewButtons = new Map<ViewPreset, HTMLButtonElement>();
  /** Cámaras del visor 3D. La vista «Planta acotada» (SVG) se elige arriba, en el conmutador del escenario. */
  const CAMERAS: Record<ViewPreset, { label: string; icon: string; announce: string }> = {
    perspective: { label: "Perspectiva", icon: ICONS.cube, announce: "Cámara en perspectiva" },
    front: { label: "Frontal", icon: ICONS.front, announce: "Cámara frontal" },
    top: { label: "Cenital", icon: ICONS.top, announce: "Cámara cenital" },
  };
  const viewBtn = (preset: ViewPreset) => {
    const { label, icon } = CAMERAS[preset];
    const b = h("button", { type: "button", class: "tool", title: label, "aria-pressed": preset === "perspective" ? "true" : "false", onclick: () => setView(preset) }, svgIcon(icon), h("span", { class: "tool__label" }, label));
    viewButtons.set(preset, b);
    return b;
  };
  // Luz del visor: «Estudio» (luz neutra de día, por defecto) y «Ambiente» (luz baja con LED bajo muebles).
  const studioBtn = h("button", { type: "button", class: "tool", "aria-pressed": "true", onclick: () => setAmbientLight(false) }, svgIcon(ICONS.sun), h("span", { class: "tool__label" }, "Estudio"));
  studioBtn.title = "Luz Estudio";
  const ambientBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => setAmbientLight(true) }, svgIcon(ICONS.moon), h("span", { class: "tool__label" }, "Ambiente"));
  ambientBtn.title = "Luz Ambiente";
  const measureBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => toggleMeasure() }, svgIcon(ICONS.ruler), h("span", { class: "tool__label" }, "Medir"));
  measureBtn.title = "Medir distancias";
  const openBtn = h("button", { type: "button", class: "tool", "aria-pressed": "false", onclick: () => toggleOpen() }, svgIcon(ICONS.door), h("span", { class: "tool__label" }, "Abrir todo"));
  openBtn.title = "Abrir o cerrar puertas y cajones";
  const toolbar = h(
    "div",
    { class: "ws-toolbar", role: "toolbar", "aria-label": "Herramientas del visor" },
    h("div", { class: "ws-toolbar__group", role: "group", "aria-label": "Cámara" }, viewBtn("perspective"), viewBtn("front"), viewBtn("top")),
    h("div", { class: "ws-toolbar__group", role: "group", "aria-label": "Iluminación" }, studioBtn, ambientBtn),
    h("div", { class: "ws-toolbar__group", role: "group", "aria-label": "Herramientas" }, measureBtn, openBtn),
  );
  const narrowMQ = window.matchMedia("(max-width: 560px)");
  const hintText = () => (narrowMQ.matches ? "Arrastra para girar" : "Arrastra para girar · Toca puertas y cajones para abrirlos");
  let defaultHint = hintText();
  const hint = h("p", { class: "ws-hint" }, defaultHint);
  narrowMQ.addEventListener("change", () => {
    const wasDefault = hint.textContent === defaultHint;
    defaultHint = hintText();
    if (wasDefault) hint.textContent = defaultHint;
  });
  const view3d = h("div", { class: "ws-view ws-view--3d" }, canvasHost, skeleton, fallback, measureStatus, hint, toolbar);

  // Planta acotada: el contenido se regenera con cada cambio de diseño.
  const planSheet = h("div", { class: "ws-plan__sheet" });
  const planScroll = h("div", { class: "ws-plan__scroll", tabindex: 0, role: "region", "aria-label": "Planta acotada. Si no cabe en pantalla, desplázala con el dedo o las flechas." }, planSheet);
  const planLegend = h("details", { class: "ws-plan__legend" }, h("summary", {}, "Leyenda de la planta"), floorPlanLegend());
  const planZoomBtn = h(
    "button",
    { type: "button", class: "btn btn--quiet btn--sm", "aria-pressed": "false", onclick: () => setPlanZoom(!planZoom, true) },
    svgIcon(ICONS.zoomIn),
    h("span", {}, "Ampliar"),
  );
  const planTools = h("div", { class: "ws-plan__tools", hidden: true }, planZoomBtn);
  const view2d = h("div", { class: "ws-view ws-view--plan", hidden: true }, planTools, planScroll, planLegend);

  const modeBtn = (value: "3d" | "plan", label: string, icon: string) => {
    const b = h("button", { type: "button", class: "view-switch__btn", "aria-pressed": String(value === mode), onclick: () => setMode(value) }, svgIcon(icon), h("span", {}, label));
    return b;
  };
  const mode3dBtn = modeBtn("3d", "3D", ICONS.cube);
  const modePlanBtn = modeBtn("plan", "Planta acotada", ICONS.plan);
  const stagebar = h(
    "div",
    { class: "ws-stagebar" },
    h("div", { class: "view-switch", role: "group", "aria-label": "Vista del escenario" }, mode3dBtn, modePlanBtn),
    h("div", { class: "ws-stagebar__tools" }, editor.toggleBtn),
  );
  const stage = h("div", { class: "ws-stage", "data-mode": "3d" }, stagebar, editor.bar, h("div", { class: "ws-stage__body" }, view3d, view2d), editor.inspector);
  // En móvil y tablet el inspector es una hoja fija: la planta deja ese hueco libre y la selección se desplaza por encima.
  new ResizeObserver(() => {
    const sheet = !wideMQ.matches && editor.active && !editor.inspector.hidden ? editor.inspector.offsetHeight : 0;
    stage.style.setProperty("--ed-sheet-h", `${sheet}px`);
    document.documentElement.style.scrollPaddingBottom = sheet ? `${sheet + 16}px` : "";
    if (sheet) requestAnimationFrame(() => editor.reveal());
  }).observe(editor.inspector);
  stage.addEventListener("keydown", (e) => {
    if (e.key === "Escape") editor.escape(e);
  });

  /* ---------- Panel lateral ---------- */
  const chat = createChat({
    send: (message, hist, o) => requestRefine(design!, message, hist, { signal: o.signal, onProgress: o.onProgress }),
    onResult: (r) => applyRefine(r),
    onUndo: () => undo(),
    onEdit: () => opts.onEdit(),
    onMessagesChange: (m) => opts.onChatChange(m),
    onBusyChange: (b) => {
      chatBusy = b;
      updateControls();
    },
    announce: opts.announce,
  });

  const cutListPanel = createCutListPanel();
  const tabs: { id: string; label: string; short?: string; panel: HTMLElement; btn?: HTMLButtonElement; hidden?: boolean }[] = [
    { id: "ws-tab-design", label: "Diseño", panel: h("div", { class: "ws-tabpanel" }) },
    { id: "ws-tab-chat", label: `Ajustar con ${brand.assistant.name}`, short: brand.assistant.name, panel: h("div", { class: "ws-tabpanel ws-tabpanel--chat" }, chat.el) },
    { id: "ws-tab-finishes", label: "Acabados", panel: h("div", { class: "ws-tabpanel" }) },
    { id: "ws-tab-cutlist", label: "Despiece", panel: h("div", { class: "ws-tabpanel" }, cutListPanel.el) },
    // Solo en escritorio y con la edición activa: aquí vive el inspector del mueble.
    { id: "ws-tab-edit", label: "Editar", panel: h("div", { class: "ws-tabpanel ws-tabpanel--edit" }), hidden: true },
  ];
  const tablist = h("div", { class: "ws-tabs", role: "tablist", "aria-label": "Panel del diseño" });
  tabs.forEach((t, i) => {
    t.btn = h(
      "button",
      { type: "button", role: "tab", id: t.id, class: "ws-tab", "aria-label": t.label, title: t.label, "aria-controls": `${t.id}-panel`, "aria-selected": i === 0 ? "true" : "false", tabindex: i === 0 ? 0 : -1, onclick: () => selectTab(i) },
      t.short ? h("span", { class: "ws-tab__long", "aria-hidden": "true" }, t.label) : t.label,
      ...(t.short ? [h("span", { class: "ws-tab__short", "aria-hidden": "true" }, t.short)] : []),
    );
    t.btn.addEventListener("keydown", (e) => {
      const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const vis = tabs.map((_, k) => k).filter((k) => !tabs[k]!.hidden);
      const at = vis.indexOf(i);
      const j = e.key === "Home" ? vis[0]! : e.key === "End" ? vis[vis.length - 1]! : vis[(at + (e.key === "ArrowRight" ? 1 : -1) + vis.length) % vis.length]!;
      selectTab(j);
      tabs[j]!.btn!.focus({ preventScroll: true });
    });
    t.panel.id = `${t.id}-panel`;
    t.panel.setAttribute("role", "tabpanel");
    t.panel.setAttribute("aria-labelledby", t.id);
    // El panel del chat ya contiene controles enfocables; los demás se desplazan con teclado.
    if (!t.panel.classList.contains("ws-tabpanel--chat")) t.panel.tabIndex = 0;
    t.panel.hidden = i !== 0;
    t.btn.hidden = Boolean(t.hidden);
    tablist.append(t.btn);
  });
  /** Marca en la tira los lados donde queda contenido por ver (el CSS difumina ese borde). */
  function paintTabsEdges() {
    const max = tablist.scrollWidth - tablist.clientWidth;
    tablist.classList.toggle("has-more-start", tablist.scrollLeft > 2);
    tablist.classList.toggle("has-more-end", max - tablist.scrollLeft > 2);
  }
  tablist.addEventListener("scroll", paintTabsEdges, { passive: true });
  if ("ResizeObserver" in window) new ResizeObserver(paintTabsEdges).observe(tablist);
  function selectTab(i: number) {
    tabs.forEach((t, k) => {
      t.btn!.setAttribute("aria-selected", String(k === i));
      t.btn!.tabIndex = k === i ? 0 : -1;
      t.panel.hidden = k !== i;
    });
    // Lleva la pestaña activa a la vista dentro de la tira, sin mover la página.
    const btn = tabs[i]!.btn!;
    if (!btn.hidden) {
      // Solo se mueve la tira (no la página): se calcula el desplazamiento a mano.
      const left = btn.offsetLeft - 36;
      const right = btn.offsetLeft + btn.offsetWidth + 36 - tablist.clientWidth;
      if (tablist.scrollLeft > left) tablist.scrollLeft = Math.max(0, left);
      else if (tablist.scrollLeft < right) tablist.scrollLeft = right;
    }
    paintTabsEdges();
    const pnl = tablist.closest<HTMLElement>(".ws-panel");
    if (pnl) pnl.scrollLeft = 0;
    if (i === 1) chat.scrollToEnd();
  }
  const editTabIndex = tabs.findIndex((t) => t.id === "ws-tab-edit");
  const wideMQ = window.matchMedia("(min-width: 1000px)");
  /** Escritorio: el inspector va en la pestaña «Editar» del panel. Móvil y tablet: hoja inferior del escenario. */
  function placeInspector() {
    const wide = wideMQ.matches;
    (wide ? tabs[editTabIndex]!.panel : stage).append(editor.inspector);
    const showTab = wide && editor.active;
    tabs[editTabIndex]!.hidden = !showTab;
    tabs[editTabIndex]!.btn!.hidden = !showTab;
    if (!showTab && !tabs[editTabIndex]!.panel.hidden) selectTab(0);
    else if (showTab) selectTab(editTabIndex);
  }
  wideMQ.addEventListener("change", () => placeInspector());
  const panel = h("aside", { class: "ws-panel", "aria-label": "Detalles del diseño" }, h("div", { class: "ws-tabs-wrap" }, tablist), ...tabs.map((t) => t.panel));

  root.replaceChildren(
    h("div", { class: "ws-inner" }, bar, h("div", { class: "ws-main" }, stage, panel), h("p", { class: "ai-notice ai-notice--ws" }, svgIcon(ICONS.info), brand.legal.aiNotice)),
  );

  const variantsDialog = createVariantsDialog({
    getDesign: () => design,
    onApply: (d) => {
      variantsDialog.close();
      if (design) history.push(design);
      applyDesign(d, "variant");
      toast("Variante aplicada", "success");
      title.focus({ preventScroll: true });
    },
    onQuota: (q) => {
      if (!quota) return;
      quota = { ...quota, variants: q };
      refreshQuota();
      opts.onQuotaChange(quota);
    },
  });

  /* ---------- Contenido del panel ---------- */
  /** Botones «Pedir a Nova que lo arregle» del panel de avisos; se bloquean con Nova trabajando o sin ajustes en el cupo. */
  let fixButtons: HTMLButtonElement[] = [];
  /**
   * Deja la petición preparada en el chat en vez de enviarla: cada ajuste gasta un cupo diario y
   * puede mover muebles, así que el cliente la revisa (o la edita) y la envía con Intro.
   */
  function askNovaToFix(warning: string) {
    if (chatBusy || (quota != null && quota.refine.remaining <= 0)) return;
    selectTab(1);
    chat.prefill(`Arregla este aviso de mi cocina: «${warning}»`);
    opts.announce(`Petición preparada. Pulsa Intro para enviarla a ${brand.assistant.name}.`);
  }
  function fixButton(warning: string) {
    const b = h(
      "button",
      { type: "button", class: "btn btn--quiet btn--xs notice-box__fix", "aria-label": `Pedir a ${brand.assistant.name} que lo arregle: ${warning}`, onclick: () => askNovaToFix(warning) },
      svgIcon(ICONS.chat),
      h("span", {}, `Pedir a ${brand.assistant.name} que lo arregle`),
    );
    fixButtons.push(b);
    return b;
  }
  function refreshFixButtons() {
    const out = quota != null && quota.refine.remaining <= 0;
    for (const b of fixButtons) {
      b.disabled = chatBusy || out;
      b.title = out ? "Has agotado los ajustes de hoy." : chatBusy ? `Espera a que ${brand.assistant.name} termine.` : "";
    }
  }

  function renderDesignTab(d: KitchenDesign) {
    fixButtons = [];
    const warnings = [...new Set([...d.notes.warnings, ...d.issues.map((i) => i.message)])];
    const errorsCount = d.issues.filter((i) => i.severity === "error").length;
    const runs = d.runs;
    const st = designStats(d);
    const facts: [string, string][] = [
      ["Distribución", layoutName(d.brief.layout)],
      ["Estancia", `${d.room.length} × ${d.room.width} × ${d.room.height} cm`],
      ["Encimera", `${formatNumber(st.counterCm / 100, 2)} m lineales`],
      ["Muebles bajos", String(st.bases)],
      ["Columnas", String(st.talls)],
      ["Muebles altos", String(st.uppers)],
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
              li.title = `${MODULE_NAMES[m.type]}, ${m.width} cm`;
              return li;
            }),
          ),
        ),
      );
    }

    tabs[0]!.panel.replaceChildren(
      h(
        "section",
        { class: "nova-note", "aria-label": `Resumen de ${brand.assistant.name}` },
        h("p", { class: "nova-note__who" }, h("span", { class: "nova-mono", "aria-hidden": "true" }, brand.assistant.name.charAt(0)), `${brand.assistant.name} · Diseñadora con IA`),
        h("p", { class: "nova-note__text" }, d.notes.summary || "Aquí tienes una propuesta para tu cocina."),
      ),
      warnings.length
        ? h(
            "div",
            { class: `notice-box${errorsCount ? " notice-box--error" : ""}` },
            h("p", { class: "notice-box__title" }, svgIcon(ICONS.alert), errorsCount ? "Revisa estos puntos con un profesional" : "A tener en cuenta"),
            h("ul", {}, ...warnings.map((w) => h("li", {}, svgIcon(ICONS.alert, "icon notice-box__mark"), h("div", { class: "notice-box__body" }, h("span", {}, w), fixButton(w))))),
          )
        : h("p", { class: "ok-box" }, svgIcon(ICONS.check), "Cumple todas las reglas de medidas y ergonomía que comprobamos."),
      h("h2", { class: "panel-title" }, "Resumen"),
      h("dl", { class: "facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("h2", { class: "panel-title" }, "Composición (cm)"),
      ...runBlocks,
    );
  }

  let handleField: HTMLFieldSetElement | null = null;
  let finishesLock: HTMLFieldSetElement;
  let finishesNote: HTMLElement;
  function renderFinishesTab(d: KitchenDesign) {
    const m = d.materials;
    const update = (patch: Partial<Materials>) => changeMaterials(patch, false);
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
    finishesLock = h(
      "fieldset",
      { class: "finishes-lock" },
      swatchGroup({ legend: "Frentes", name: "ws-front", path: "materials.front", value: m.front, options: FRONT_FINISHES, size: "sm", onChange: (v) => update({ front: v }) }),
      doorField,
      handleField,
      swatchGroup({ legend: "Encimera", name: "ws-counter", path: "materials.countertop", value: m.countertop, options: COUNTERTOPS, size: "sm", onChange: (v) => update({ countertop: v }) }),
      swatchGroup({ legend: "Suelo", name: "ws-floor", path: "materials.floor", value: m.floor, options: FLOORS, size: "sm", onChange: (v) => update({ floor: v }) }),
      swatchGroup({ legend: "Frente de azulejo", name: "ws-tile", path: "materials.tile", value: m.tile, options: TILES, size: "sm", onChange: (v) => update({ tile: v }) }),
    );
    finishesNote = h("p", { class: "panel-lead finishes-note", role: "status", hidden: !chatBusy }, `Espera a que ${brand.assistant.name} termine.`);
    finishesLock.disabled = chatBusy;
    tabs[2]!.panel.replaceChildren(h("p", { class: "panel-lead" }, "Los cambios se ven al instante y no gastan diseños."), finishesNote, finishesLock);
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
          onSelect: (id) => {
            if (editor.active) editor.select(id);
          },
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
    currentView = p;
    viewer?.setView(p);
    viewButtons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === p)));
    opts.announce(CAMERAS[p].announce);
  }

  /** Refleja en los botones la luz real del visor (arranca en «Estudio»). */
  function refreshLightButtons() {
    const ambient = viewer?.isNight ?? false;
    studioBtn.setAttribute("aria-pressed", String(!ambient));
    ambientBtn.setAttribute("aria-pressed", String(ambient));
  }

  /** «Estudio» (luz neutra de día) o «Ambiente» (luz baja y LED bajo muebles). */
  function setAmbientLight(ambient: boolean) {
    if (!viewer) return;
    if (viewer.isNight !== ambient) viewer.setNight(ambient);
    refreshLightButtons();
    opts.announce(ambient ? "Iluminación Ambiente" : "Iluminación Estudio");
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

  /**
   * Cambio de acabados, único camino para la pestaña Acabados y la presentación: apila deshacer,
   * actualiza visor, título y despiece, y avisa con `onDesignChange` (que guarda el proyecto).
   */
  function changeMaterials(patch: Partial<Materials>, fromPresentation: boolean) {
    if (!design || chatBusy) return;
    const next = { ...design.materials, ...patch };
    if (next.doorStyle === "gola") next.handle = "sin-tirador";
    else if (patch.doorStyle && next.handle === "sin-tirador") next.handle = "barra-negra";
    if (JSON.stringify(next) === JSON.stringify(design.materials)) return;
    history.push(design);
    design = { ...design, materials: next };
    rev++;
    if (handleField) {
      setRadioValue(handleField, next.handle);
      handleField.disabled = next.doorStyle === "gola";
    }
    viewer?.setMaterials(next);
    renderHeading(design);
    cutListPanel.update(design);
    // Desde la presentación la pestaña no tiene el foco: se repinta para que refleje el cambio.
    if (fromPresentation) renderFinishesTab(design);
    updateControls();
    opts.onDesignChange(design, "materials");
  }

  /* ---------- Presentación al cliente ---------- */
  const presentation = createPresentation({
    getDesign: () => design,
    getProjectInfo: () => opts.getProjectInfo?.() ?? null,
    cameras: (Object.keys(CAMERAS) as ViewPreset[]).map((id) => ({ id, label: CAMERAS[id].label, icon: CAMERAS[id].icon })),
    getState: () => ({ view: currentView, night: viewer?.isNight ?? false, open: openBtn.getAttribute("aria-pressed") === "true" }),
    setView,
    setNight: (ambient) => setAmbientLight(ambient),
    toggleOpen,
    changeMaterials: (patch) => changeMaterials(patch, true),
    mountViewer: (host) => {
      host.append(canvasHost);
      requestAnimationFrame(() => viewer?.resize());
    },
    unmountViewer: () => {
      view3d.prepend(canvasHost);
      requestAnimationFrame(() => viewer?.resize());
    },
    announce: opts.announce,
  });

  function openPresentation() {
    if (!design || !viewer || chatBusy) return;
    if (measureOn) toggleMeasure(false);
    if (editor.active) editor.setActive(false);
    presentation.open(presentBtn);
  }

  /* ---------- Propuesta en PDF y diseño en JSON ---------- */
  function saveBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  async function generateProposal(o: ProposalOptions, progress: (text: string) => void) {
    if (!design || !viewer) throw new Error("La vista 3D no está disponible, así que no se pueden capturar las imágenes.");
    const d = design;
    const project = opts.getProjectInfo?.() ?? null;
    progress("Capturando las vistas 3D…");
    await nextFrame();
    const shots = viewer.captureViews(["perspective", "front", "top"], 1600, 1000);
    if (shots.length < 3) throw new Error("No se han podido capturar las vistas 3D.");
    progress("Preparando la planta y el logotipo…");
    const capture = await import("../pdf/capture");
    const [logo, plan] = await Promise.all([capture.rasterizeLogo(), capture.rasterizePlan(d, `Planta acotada de tu cocina ${layoutPhrase(d.brief.layout)}`)]);
    const cutList = cutListPanel.getCutList();
    progress("Componiendo el PDF…");
    const { buildProposalPdf } = await import("../pdf/proposal");
    const { blob, fileName } = await buildProposalPdf({
      design: d,
      project,
      date: new Date(),
      note: o.note,
      includeCutList: o.includeCutList,
      cutList,
      images: {
        logo,
        cover: shots[0]!,
        views: [
          { label: "Vista frontal", dataUrl: shots[1]! },
          { label: "Vista cenital", dataUrl: shots[2]! },
        ],
        plan,
      },
      onProgress: progress,
    });
    saveBlob(blob, fileName);
    toast("Propuesta en PDF generada", "success");
    opts.announce("Propuesta en PDF generada");
  }

  const proposalDialog = createProposalDialog({ onGenerate: generateProposal });

  function downloadJson() {
    if (!design) return;
    const name = designFileName(brand.fileSlug, opts.getProjectInfo?.() ?? null, new Date());
    saveBlob(new Blob([`${JSON.stringify(design, null, 2)}\n`], { type: "application/json" }), name);
  }

  /* ---------- Diseño actual: título, planta, paneles y visor ---------- */
  function renderHeading(d: KitchenDesign) {
    const project = opts.getProjectInfo?.() ?? null;
    const phrase = `Cocina ${layoutPhrase(d.brief.layout)}`;
    title.textContent = project?.title?.trim() || `Tu cocina ${layoutPhrase(d.brief.layout)}`;
    meta.textContent = `${project?.title?.trim() ? `${phrase} · ` : ""}${d.room.length} × ${d.room.width} cm · ${findFinish(FRONT_FINISHES, d.materials.front).label} · ${findFinish(COUNTERTOPS, d.materials.countertop).label}`;
  }

  /** La planta se ajusta al ancho disponible; «Ampliar» la muestra a tamaño de detalle con desplazamiento. */
  let planZoom = false;
  let lastFit = 0;
  const stageFitWidth = () => (stage.clientWidth ? stage.clientWidth - 24 : 0);

  function renderPlan(d: KitchenDesign) {
    lastFit = stageFitWidth();
    const svg = floorPlanElement(d, {
      title: `Planta acotada de tu cocina ${layoutPhrase(d.brief.layout)}`,
      fitWidth: planZoom || !lastFit ? undefined : lastFit,
    });
    planSheet.replaceChildren(svg);
    sizePlanSheet(svg, d);
    editor.render(d, svg);
    const reduced = svg.getAttribute("data-reduced") === "true";
    planTools.hidden = !(reduced || planZoom);
  }

  /** En ampliado, el ancho es el justo para que el módulo más estrecho mida al menos 44 px (y el texto se lea). */
  function sizePlanSheet(svg: SVGSVGElement, d: KitchenDesign) {
    planSheet.classList.toggle("is-zoomed", planZoom);
    if (!planZoom) {
      planSheet.style.minWidth = "";
      return;
    }
    const vbW = svg.viewBox.baseVal.width || 600;
    const minModule = Math.min(...[...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])].filter((m) => m.type !== "filler").map((m) => m.width), 60);
    planSheet.style.minWidth = `${Math.round(Math.min(1700, Math.max(760, (vbW * 44) / Math.max(minModule, 30))))}px`;
  }

  function setPlanZoom(on: boolean, announceIt = false) {
    if (on === planZoom) return;
    planZoom = on;
    planZoomBtn.setAttribute("aria-pressed", String(on));
    planZoomBtn.replaceChildren(svgIcon(on ? ICONS.zoomOut : ICONS.zoomIn), h("span", {}, on ? "Ajustar" : "Ampliar"));
    planZoomBtn.setAttribute("aria-label", on ? "Ajustar la planta al ancho" : "Ampliar la planta para ver el detalle");
    if (design) renderPlan(design);
    // Centra la vista en la selección, si la hay.
    requestAnimationFrame(() => {
      const sel = planSheet.querySelector<SVGElement>('[aria-selected="true"]');
      if (sel) sel.scrollIntoView({ block: "center", inline: "center" });
      else planScroll.scrollTo({ left: 0, top: 0 });
    });
    if (announceIt) opts.announce(on ? "Planta ampliada" : "Planta ajustada al ancho");
  }

  /** En móvil, si a ancho ajustado los módulos miden menos de 44 px, se amplía al editar. */
  function ensureTouchTargets() {
    if (!editor.active || mode !== "plan" || planZoom) return;
    const svg = planSheet.querySelector("svg");
    if (!svg) return;
    const coarse = window.matchMedia("(pointer: coarse)").matches || svg.getAttribute("data-reduced") === "true";
    if (!coarse) return;
    const widths = [...svg.querySelectorAll<SVGElement>("[data-module-id]")].filter((e) => e.getAttribute("data-module-type") !== "filler").map((e) => e.getBoundingClientRect().width);
    if (widths.length && Math.min(...widths) < 44) {
      setPlanZoom(true);
      opts.announce("Planta ampliada para poder tocar los muebles.");
    }
  }

  window.addEventListener("resize", () => {
    if (!design || editor.isDragging() || Math.abs(stageFitWidth() - lastFit) < 30) return;
    renderPlan(design);
  });

  function renderAll(d: KitchenDesign) {
    renderHeading(d);
    renderPlan(d);
    renderDesignTab(d);
    renderFinishesTab(d);
    cutListPanel.update(d);
  }

  let lastRoomKey = "";
  /** Envía el diseño al visor. La cámara solo se reinicia si cambia la sala. */
  async function syncViewer(d: KitchenDesign) {
    skeleton.hidden = viewer != null;
    fallback.hidden = true;
    try {
      await ensureViewer();
      viewer!.setDesign(d);
      viewer!.setSelectMode(editor.active);
      if (editor.active) viewer!.highlight(editor.selectedId);
      const roomKey = JSON.stringify(d.room);
      if (roomKey !== lastRoomKey) {
        currentView = "perspective";
        viewButtons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === "perspective")));
      }
      lastRoomKey = roomKey;
      refreshLightButtons();
      openBtn.setAttribute("aria-pressed", "false");
      openBtn.querySelector(".tool__label")!.textContent = "Abrir todo";
      if (measureOn) toggleMeasure(false);
      toolbar.hidden = false;
      exportMenu.setEnabled("png", true);
      exportMenu.setEnabled("proposal", true);
      viewerOk = true;
    } catch {
      viewerOk = false;
      exportMenu.setEnabled("proposal", false);
      fallback.hidden = false;
      toolbar.hidden = true;
      hint.hidden = true;
      exportMenu.setEnabled("png", false);
    } finally {
      skeleton.hidden = true;
      updateControls();
    }
  }

  /** Aplica un diseño nuevo (ajuste, variante, deshacer o rehacer). Quien llama gestiona la pila. */
  function applyDesign(next: KitchenDesign, source: DesignChangeSource) {
    design = next;
    rev++;
    renderAll(next);
    if (viewer) void syncViewer(next);
    updateControls();
    opts.onDesignChange(next, source);
  }

  function applyRefine(r: RefineResult): number {
    if (quota) {
      quota = { ...quota, refine: r.quota };
      refreshQuota();
      opts.onQuotaChange(quota);
    }
    // Sin cambios: no se apila deshacer ni se toca la escena.
    if (r.changed) {
      if (design) history.push(design);
      applyDesign(r.design, "refine");
    }
    return rev;
  }

  /* ---------- Deshacer y rehacer ---------- */
  function updateControls() {
    if (finishesLock) {
      finishesLock.disabled = chatBusy;
      finishesNote.hidden = !chatBusy;
    }
    presentBtn.disabled = chatBusy || !viewerOk;
    undoBtn.disabled = chatBusy || !history.canUndo;
    redoBtn.disabled = chatBusy || !history.canRedo;
    variantsBtn.disabled = chatBusy || (quota != null && quota.variants.remaining <= 0);
    regenBtn.disabled = chatBusy || (quota != null && quota.remaining <= 0);
    for (const b of [undoBtn, redoBtn]) {
      if (b.disabled && document.activeElement === b) title.focus({ preventScroll: true });
    }
    refreshFixButtons();
    editor.setLocked(chatBusy);
    chat.setUndoState(rev, history.canUndo && !chatBusy);
  }

  function undo() {
    if (!design || chatBusy) return;
    const prev = history.undo(design);
    if (!prev) return;
    applyDesign(prev, "undo");
    opts.announce("Cambio deshecho");
  }

  function redo() {
    if (!design || chatBusy) return;
    const next = history.redo(design);
    if (!next) return;
    applyDesign(next, "redo");
    opts.announce("Cambio rehecho");
  }

  document.addEventListener("keydown", (e) => {
    if (root.hidden || e.altKey || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    if (key === "y" || e.shiftKey) redo();
    else undo();
  });

  /* ---------- Cupos ---------- */
  function refreshQuota() {
    quotaEl.textContent = quota ? `${quota.remaining} de ${quota.limit} diseños hoy` : "";
    const noVariants = quota != null && quota.variants.remaining <= 0;
    variantsNote.hidden = !noVariants;
    variantsBtn.title = noVariants ? "Has usado todas las variantes de hoy. Vuelve mañana." : "";
    if (noVariants) variantsBtn.setAttribute("aria-describedby", variantsNoteId);
    else variantsBtn.removeAttribute("aria-describedby");
    chat.setQuota(quota ? quota.refine.remaining : null);
    updateControls();
  }

  /* ---------- Vista: 3D o planta acotada ---------- */
  function setMode(next: "3d" | "plan") {
    if (next === mode) return;
    mode = next;
    const plan = next === "plan";
    stage.dataset.mode = next;
    view3d.hidden = plan;
    view2d.hidden = !plan;
    exportMenu.setVisible("png", !plan);
    mode3dBtn.setAttribute("aria-pressed", String(!plan));
    modePlanBtn.setAttribute("aria-pressed", String(plan));
    if (plan) {
      planScroll.scrollTo({ left: 0, top: 0 });
      requestAnimationFrame(() => ensureTouchTargets());
    }
    else requestAnimationFrame(() => viewer?.resize());
    opts.announce(plan ? "Planta acotada" : "Vista 3D");
  }

  function printPlan() {
    if (!design) return;
    const d = design;
    const date = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    const host = h(
      "div",
      { class: "print-host" },
      h(
        "div",
        { class: "fp-sheet" },
        h(
          "header",
          { class: "print-head" },
          h("p", { class: "print-head__brand" }, brand.productName),
          h("h1", { class: "print-head__title" }, `Planta acotada · Cocina ${layoutPhrase(d.brief.layout)}`),
          h("p", { class: "print-head__meta" }, `${d.room.length} × ${d.room.width} × ${d.room.height} cm · ${date}`),
        ),
        floorPlanElement(d, { title: `Planta acotada de tu cocina ${layoutPhrase(d.brief.layout)}` }),
        floorPlanLegend(),
        h("p", { class: "print-foot" }, brand.legal.aiNotice),
      ),
    );
    const cleanup = () => {
      host.remove();
      document.body.classList.remove("is-printing-plan");
    };
    document.body.append(host);
    document.body.classList.add("is-printing-plan");
    window.addEventListener("afterprint", cleanup, { once: true });
    try {
      window.print();
    } catch {
      cleanup();
    }
  }

  function downloadSvg() {
    if (!design) return;
    const raw = floorPlanSvg(design);
    // Un SVG suelto no ve la hoja de estilos de la página: se incrusta.
    const vb = /viewBox="([\d.\-]+) ([\d.\-]+) ([\d.\-]+) ([\d.\-]+)"/.exec(raw);
    const w = 1400;
    const hgt = vb ? Math.round((w * Number(vb[4])) / Number(vb[3])) : 1000;
    const open = raw.indexOf(">") + 1;
    const head = raw.slice(0, open).replace("<svg ", `<svg width="${w}" height="${hgt}" `);
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n${head}<style><![CDATA[${floorplanCss}]]></style>${raw.slice(open)}`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${brand.fileSlug}-planta-${design.brief.layout}-${design.room.length}x${design.room.width}.svg`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    async show(d: KitchenDesign, q: QuotaInfo | null, showMode: ShowMode = "restore") {
      if (showMode === "new") {
        history.clear();
        chat.reset();
      } else if (showMode === "regenerate" && design) {
        history.push(design);
      } else if (showMode === "restore" && design?.id !== d.id) {
        history.clear();
      }
      design = d;
      rev++;
      quota = q;
      renderAll(d);
      refreshQuota();
      await syncViewer(d);
    },
    setQuota(q: QuotaInfo | null) {
      quota = q;
      refreshQuota();
    },
    restoreChat(messages: ChatMessage[]) {
      chat.restore(messages);
    },
    /** Despiece del diseño mostrado (null si aún no hay diseño). Para el PDF. */
    getCutList() {
      return cutListPanel.getCutList();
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
