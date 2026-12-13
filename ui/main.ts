import "@fontsource-variable/geologica/wght.css";
import "@fontsource-variable/instrument-sans/index.css";
import "./styles/base.css";
import "./styles/landing.css";
import "./styles/wizard.css";
import "./styles/workspace.css";
import "./styles/floorplan.css";
import "./styles/chat.css";
import "./styles/editor.css";
import "./styles/auth.css";

import { brand } from "../config/brand";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { ApiError, fetchQuota, requestDesign, type Quota, type QuotaInfo } from "./api";
import type { ChatMessage } from "./components/chat";
import { auth } from "./components/auth";
import { createAuthFlow } from "./components/authFlow";
import { h, prefersReducedMotion, qs } from "./dom";
import { layoutPhrase } from "./components/labels";
import { createProgressDialog } from "./components/progress";
import { toast } from "./components/toast";
import { createWizard } from "./components/wizard";
import { createWorkspace, type ShowMode, type Workspace } from "./components/workspace";
import { loadChat, loadDesign, loadRequest, saveChat, saveDesign, saveRequest } from "./state";

const landing = qs("[data-landing]");
const workspaceRoot = qs("[data-workspace]");
const live = qs("[data-live]");
const header = qs("[data-header]");
const savedBanner = qs("[data-saved-banner]");
const baseTitle = document.title;

let currentDesign: KitchenDesign | null = loadDesign();
let quota: QuotaInfo | null = null;
/** Mensajes del chat con Nova, ligados al diseño mostrado (`cocina:chat:v1`). */
let chatMessages: ChatMessage[] = [];
{
  const saved = loadChat();
  if (currentDesign && saved && saved.designId === currentDesign.id) chatMessages = saved.messages;
}
/** Petición del formulario con los cambios hechos desde el espacio de trabajo, aún sin volcar al asistente. */
let pendingRequest: DesignRequest | null = null;
let workspace: Workspace | null = null;
let controller: AbortController | null = null;

/* ---------- Anuncios para lectores de pantalla ---------- */
function announce(message: string) {
  live.textContent = "";
  window.setTimeout(() => (live.textContent = message), 30);
}

/* ---------- Animaciones de entrada ---------- */
function setupReveal() {
  const items = document.querySelectorAll<HTMLElement>(".reveal");
  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  document.documentElement.classList.add("has-reveal");
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("is-visible");
        io.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
  );
  items.forEach((el, i) => {
    el.style.setProperty("--reveal-delay", `${Math.min(i % 4, 3) * 70}ms`);
    io.observe(el);
  });
}

/**
 * Gesto firma: cada sección «enciende» su línea de luz la primera vez que entra
 * en vista (una sola vez). Con movimiento reducido las líneas ya están encendidas.
 */
function setupLight() {
  const targets = document.querySelectorAll<HTMLElement>(".section, .site-footer");
  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("is-lit"));
    return;
  }
  document.documentElement.classList.add("has-lit");
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("is-lit");
        io.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0 },
  );
  targets.forEach((el) => io.observe(el));
}

function setupHeader() {
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

/* ---------- Sesión de tienda ---------- */
const authFlow = createAuthFlow(qs("[data-account]"));
let lastAuthKey = "";
auth.subscribe((s) => {
  const key = `${s.status}:${s.mustChange}`;
  if (key === lastAuthKey) return;
  lastAuthKey = key;
  if (s.status === "anon") {
    quota = null;
    workspace?.setQuota(null);
  } else if (s.status === "user" && !s.mustChange) {
    void fetchQuota().then((q) => {
      if (!q || auth.get().status !== "user") return;
      quota = q;
      workspace?.setQuota(q);
    });
  }
});

/* ---------- Formulario ---------- */
let saveTimer = 0;
const wizard = createWizard(qs("[data-wizard]"), {
  initial: loadRequest(),
  onChange: (req) => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => saveRequest(req), 300);
  },
  onSubmit: (req) => void generate(req),
});

const progress = createProgressDialog(() => controller?.abort());

/** Fusiona el cupo de diseños que devuelve /api/design con el resto de cupos. */
function mergeQuota(q: Quota): QuotaInfo {
  return { ...(quota ?? { refine: q, variants: q }), ...q };
}

async function generate(req: DesignRequest, regenerate = false) {
  if (controller) return;
  // El asistente ya se guarda en el navegador: pedir acceso no pierde ningún dato.
  saveRequest(req);
  if (!authFlow.require(() => void generate(req, regenerate))) return;
  controller = new AbortController();
  // «Otra propuesta» parte de la petición ya sincronizada con los cambios de Nova y de los acabados.
  if (regenerate) wizard.setRequest(req);
  pendingRequest = null;
  saveRequest(req);
  wizard.setBusy(true);
  progress.open();
  try {
    const result = await requestDesign(req, { signal: controller.signal, onProgress: (step) => progress.step(step) });
    progress.step("viewer");
    currentDesign = result.design;
    quota = (await fetchQuota()) ?? mergeQuota(result.quota);
    saveDesign(result.design);
    if (!regenerate) chatMessages = [];
    saveChat({ designId: result.design.id, messages: chatMessages });
    await showWorkspace(true, regenerate ? "regenerate" : "new");
    toast(`${brand.assistant.name} ha terminado tu cocina ${layoutPhrase(result.design.brief.layout)}.`, "success");
  } catch (err) {
    if (controller.signal.aborted) {
      toast("Has cancelado el diseño. No se ha descontado de tus diseños del día.", "info");
    } else if (err instanceof ApiError && (err.kind === "login_required" || err.kind === "must_change_password")) {
      // El aviso de sesión ya abre el diálogo (api.ts): solo queda reanudar el diseño al terminar.
      authFlow.defer(() => void generate(req, regenerate));
    } else if (err instanceof ApiError) {
      if (err.fields.length) {
        showLanding("#disenar");
        wizard.showServerErrors(err.fields);
      }
      toast(err.message, "error");
    } else {
      toast("No hemos podido generar el diseño, inténtalo de nuevo.", "error");
    }
  } finally {
    progress.close();
    wizard.setBusy(false);
    controller = null;
  }
}

/* ---------- Vistas: landing y espacio de trabajo ---------- */
function ensureWorkspace() {
  workspace ??= createWorkspace(workspaceRoot, {
    onEdit: () => {
      location.hash = "#disenar";
    },
    onRegenerate: () => void generate(formRequest(), true),
    onDesignChange: (design) => {
      currentDesign = design;
      saveDesign(design);
      saveChat({ designId: design.id, messages: chatMessages });
      syncRequest(design);
    },
    onChatChange: (messages) => {
      chatMessages = messages;
      saveChat({ designId: currentDesign?.id, messages });
    },
    onQuotaChange: (q) => {
      quota = q;
    },
    announce,
  });
  if (chatMessages.length) workspace.restoreChat(chatMessages);
  return workspace;
}

const formRequest = (): DesignRequest => pendingRequest ?? wizard.getRequest();

/** Si Nova o los acabados cambian distribución, electrodomésticos o materiales, «Editar datos» debe reflejarlo. */
function syncRequest(design: KitchenDesign) {
  const req = formRequest();
  const next: DesignRequest = {
    ...req,
    brief: { ...req.brief, layout: design.brief.layout, appliances: structuredClone(design.brief.appliances) },
    materials: { ...design.materials },
  };
  if (JSON.stringify(next) === JSON.stringify(req)) return;
  saveRequest(next);
  pendingRequest = next;
}

async function showWorkspace(push: boolean, mode: ShowMode = "restore") {
  if (!currentDesign) return;
  const ws = ensureWorkspace();
  landing.hidden = true;
  workspaceRoot.hidden = false;
  document.body.classList.add("is-workspace");
  document.title = `Tu cocina ${layoutPhrase(currentDesign.brief.layout)} · ${brand.productName}`;
  if (push && location.hash !== "#resultado") history.pushState({ view: "resultado" }, "", "#resultado");
  window.scrollTo({ top: 0 });
  quota ??= await fetchQuota();
  await ws.show(currentDesign, quota, mode);
  ws.focusTitle();
}

function showLanding(targetHash?: string) {
  if (pendingRequest) {
    wizard.setRequest(pendingRequest);
    pendingRequest = null;
  }
  const wasWorkspace = !workspaceRoot.hidden;
  workspaceRoot.hidden = true;
  landing.hidden = false;
  document.body.classList.remove("is-workspace");
  document.title = baseTitle;
  renderSavedBanner();
  const target = targetHash ? document.querySelector<HTMLElement>(targetHash) : null;
  if (target) {
    target.scrollIntoView({ block: "start" });
    if (wasWorkspace) qs<HTMLElement>("#designer-title").focus({ preventScroll: true });
  }
}

function renderSavedBanner() {
  if (!currentDesign) {
    savedBanner.hidden = true;
    return;
  }
  const date = new Date(currentDesign.createdAt);
  const when = Number.isNaN(date.getTime()) ? "" : ` del ${date.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}`;
  savedBanner.replaceChildren(
    h("p", {}, `Tienes guardada tu cocina ${layoutPhrase(currentDesign.brief.layout)}${when}.`),
    h("a", { class: "btn btn--soft btn--sm", href: "#resultado" }, "Ver mi diseño"),
  );
  savedBanner.hidden = false;
}

function route() {
  const hash = location.hash;
  if (hash === "#resultado") {
    if (currentDesign) {
      if (workspaceRoot.hidden) void showWorkspace(false);
      return;
    }
    history.replaceState(null, "", "#disenar");
    showLanding("#disenar");
    return;
  }
  if (!workspaceRoot.hidden) showLanding(hash || undefined);
}

window.addEventListener("popstate", route);
window.addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") workspace?.resize();
});

setupReveal();
setupLight();
setupHeader();
renderSavedBanner();
void authFlow.init();
qs("#designer-title").setAttribute("tabindex", "-1");
if (location.hash === "#resultado") route();
