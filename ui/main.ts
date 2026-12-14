import "@fontsource-variable/geologica/wght.css";
import "@fontsource-variable/instrument-sans/index.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/wizard.css";
import "./styles/workspace.css";
import "./styles/cutlist.css";
import "./styles/floorplan.css";
import "./styles/chat.css";
import "./styles/editor.css";
import "./styles/auth.css";

import { brand } from "../config/brand";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { ApiError, fetchQuota, requestDesign, type Quota, type QuotaInfo } from "./api";
import { createAppBar } from "./components/appBar";
import { auth } from "./components/auth";
import { createAuthFlow } from "./components/authFlow";
import type { ChatMessage } from "./components/chat";
import { openClientDialog } from "./components/clientDialog";
import { confirmDialog } from "./components/confirmDialog";
import { layoutPhrase } from "./components/labels";
import { createProgressDialog } from "./components/progress";
import { createProjectsView } from "./components/projectsView";
import { toast } from "./components/toast";
import { createWizard } from "./components/wizard";
import { createWorkspace, type ShowMode, type Workspace } from "./components/workspace";
import { qs } from "./dom";
import { getCurrentProject, setCurrentProject } from "./projectContext";
import { buildSaveBody, createProject, deleteProject, getProject, listProjects, updateProject, type ClientData, type ProjectFull, type ProjectSummary } from "./projectsApi";
import { type ProjectStatusId } from "./projectStatus";
import { createProjectSync, type ProjectSync } from "./projectSync";
import { PROJECTS_HASH, designHash, parseHash, workspaceHash } from "./routes";
import {
  clearAllLocal,
  clearPending,
  defaultRequest,
  forgetProject,
  hasPending,
  loadChat,
  loadDesign,
  loadRequest,
  markPending,
  requestFromDesign,
  saveChat,
  saveDesign,
  saveRequest,
} from "./state";

const loginHost = qs("[data-login]");
const appRoot = qs("[data-app]");
const projectsRoot = qs("[data-projects]");
const designerRoot = qs("[data-designer]");
const loadingEl = qs("[data-loading]");
const workspaceRoot = qs("[data-workspace]");
const live = qs("[data-live]");
const baseTitle = document.title;

/** Proyecto abierto: sus datos, el diseño y todo lo que se guarda por él. */
interface OpenProject {
  id: string;
  title: string;
  status: ProjectStatusId;
  client: ClientData;
  design: KitchenDesign | null;
  /** Mensajes del chat con Nova, ligados al diseño mostrado. */
  chat: ChatMessage[];
  /** Petición del formulario con los cambios hechos desde el espacio de trabajo, aún sin volcar al asistente. */
  pendingRequest: DesignRequest | null;
  sync: ProjectSync;
}

type View = "none" | "login" | "loading" | "projects" | "designer" | "workspace";

let view: View = "none";
let current: OpenProject | null = null;
let quota: QuotaInfo | null = null;
let workspace: Workspace | null = null;
let workspaceProjectId: string | null = null;
let controller: AbortController | null = null;
let nextMode: ShowMode | null = null;
let navSeq = 0;
/** Envíos con cambios sin guardar de proyectos que ya no están abiertos (se reintentan al volver la conexión). */
const liveSyncs = new Set<ProjectSync>();

/* ---------- Anuncios para lectores de pantalla ---------- */
function announce(message: string) {
  live.textContent = "";
  window.setTimeout(() => (live.textContent = message), 30);
}

function showView(v: View) {
  view = v;
  loginHost.hidden = v !== "login";
  appRoot.hidden = v === "login" || v === "none";
  projectsRoot.hidden = v !== "projects";
  designerRoot.hidden = v !== "designer";
  loadingEl.hidden = v !== "loading";
  workspaceRoot.hidden = v !== "workspace";
}

/* ---------- Barra superior y sesión ---------- */
const appBar = createAppBar(qs("[data-header]"), {
  onStatusChange: (status) => {
    if (!current) return;
    current.status = status;
    appBar.setStatus(status);
    syncContext(current);
    persist(current);
  },
  onEditClient: () => editCurrentClient(),
});

const authFlow = createAuthFlow({
  accountHost: appBar.accountHost,
  loginHost,
  beforeSignOut: async () => {
    await leaveProject();
    await Promise.all([...liveSyncs].map((s) => s.flush().catch(() => false)));
  },
  afterSignOut: () => {
    if ([...liveSyncs].every((s) => !s.isDirty())) {
      liveSyncs.clear();
      // Nada pendiente: no deja datos de clientes en este equipo.
      clearAllLocal();
    }
  },
});

let lastAuthKey = "";
auth.subscribe((s) => {
  const key = `${s.status}:${s.mustChange}`;
  if (key === lastAuthKey) return;
  lastAuthKey = key;
  if (s.status === "anon") {
    quota = null;
    workspace?.setQuota(null);
    detachCurrent();
  } else if (s.status === "user" && !s.mustChange) {
    void fetchQuota().then((q) => {
      if (!q || auth.get().status !== "user") return;
      quota = q;
      workspace?.setQuota(q);
    });
    retryAll();
  }
  void renderRoute();
});

/* ---------- Guardado ---------- */
function syncContext(p: OpenProject) {
  appBar.setProject({ title: p.title, clientName: p.client.name, status: p.status });
  setCurrentProject({ id: p.id, title: p.title, status: p.status, client: { name: p.client.name, phone: p.client.phone, email: p.client.email, address: p.client.address } });
}

/** Anota un cambio del proyecto: copia local inmediata y envío al servidor con espera. */
function persist(p: OpenProject) {
  markPending(p.id);
  p.sync.schedule();
  if (current === p) appBar.setSync("saving");
}

function retryAll() {
  for (const s of [...liveSyncs]) {
    if (s.isDirty()) s.retry();
    else if (current?.sync !== s) liveSyncs.delete(s);
  }
  current?.sync.retry();
}
window.addEventListener("online", retryAll);
// Al cerrar o ocultar la pestaña se intenta enviar lo pendiente (la copia local ya está hecha).
window.addEventListener("pagehide", () => void current?.sync.flush());

function makeSync(p: OpenProject): ProjectSync {
  let lastNotified = "";
  return createProjectSync({
    save: async () => {
      await updateProject(p.id, buildSaveBody(p));
    },
    onState: (state, err) => {
      if (state === "saved") {
        clearPending(p.id);
        lastNotified = "";
      }
      if (current === p) appBar.setSync(state);
      const note = state === "offline" ? "offline" : state === "error" ? `error:${err?.message ?? ""}` : "";
      if (note && note !== lastNotified) {
        lastNotified = note;
        toast(state === "offline" ? "Sin conexión. Tus cambios se han guardado en este equipo y se enviarán al volver la conexión." : `${err?.message ?? "No se han podido guardar los cambios."} Se han guardado en este equipo.`, state === "offline" ? "info" : "error");
      }
    },
  });
}

/* ---------- Abrir y cerrar proyectos ---------- */
async function openProject(id: string): Promise<boolean> {
  let server: ProjectFull;
  try {
    server = await getProject(id);
  } catch (err) {
    if (err instanceof ApiError && err.kind === "login_required") return false;
    toast(err instanceof ApiError ? (err.status === 404 ? "No encontramos ese proyecto." : err.message) : "No hemos podido abrir el proyecto.", "error");
    return false;
  }
  let design = server.design;
  let unsent = false;
  // Cambios que no llegaron al servidor (sin conexión o pestaña cerrada): manda la copia de este equipo.
  if (hasPending(id)) {
    const local = loadDesign(id);
    if (local) {
      design = local;
      unsent = true;
    }
  }
  const savedChat = loadChat(id);
  const proj: OpenProject = {
    id,
    title: server.title,
    status: server.status,
    client: server.client,
    design,
    chat: design && savedChat && savedChat.designId === design.id ? savedChat.messages : [],
    pendingRequest: null,
    sync: undefined as unknown as ProjectSync,
  };
  proj.sync = makeSync(proj);
  current = proj;
  liveSyncs.add(proj.sync);
  wizard.setRequest(loadRequest(id) ?? requestFromDesign(design) ?? defaultRequest());
  syncContext(proj);
  appBar.setSync("idle");
  if (unsent) persist(proj);
  return true;
}

/** Suelta el proyecto abierto sin esperar al servidor (sesión caducada o cerrada). Lo pendiente queda para reintentar. */
function detachCurrent() {
  flushRequestSave();
  if (current) {
    current.sync.dispose();
    if (!current.sync.isDirty()) liveSyncs.delete(current.sync);
  }
  current = null;
  setCurrentProject(null);
  appBar.setProject(null);
}

/** Cierra el proyecto abierto guardando antes lo pendiente. */
async function leaveProject() {
  if (!current) return;
  flushRequestSave();
  await current.sync.flush();
  detachCurrent();
}

/* ---------- Asistente ---------- */
let reqTimer = 0;
let reqPending: { id: string; req: DesignRequest } | null = null;
function flushRequestSave() {
  window.clearTimeout(reqTimer);
  if (reqPending) saveRequest(reqPending.id, reqPending.req);
  reqPending = null;
}

const wizard = createWizard(qs("[data-wizard]"), {
  initial: defaultRequest(),
  onChange: (req) => {
    if (!current) return;
    reqPending = { id: current.id, req };
    window.clearTimeout(reqTimer);
    reqTimer = window.setTimeout(flushRequestSave, 300);
  },
  onSubmit: (req) => void generate(req),
});

const progress = createProgressDialog(() => controller?.abort());

/** Fusiona el cupo de diseños que devuelve /api/design con el resto de cupos. */
function mergeQuota(q: Quota): QuotaInfo {
  return { ...(quota ?? { refine: q, variants: q }), ...q };
}

const formRequest = (): DesignRequest => current?.pendingRequest ?? wizard.getRequest();

async function generate(req: DesignRequest, regenerate = false) {
  if (controller || !current) return;
  const proj = current;
  saveRequest(proj.id, req);
  controller = new AbortController();
  // «Otra propuesta» parte de la petición ya sincronizada con los cambios de Nova y de los acabados.
  if (regenerate) wizard.setRequest(req);
  proj.pendingRequest = null;
  wizard.setBusy(true);
  progress.open();
  try {
    const result = await requestDesign(req, { signal: controller.signal, onProgress: (step) => progress.step(step) });
    progress.step("viewer");
    proj.design = result.design;
    quota = (await fetchQuota()) ?? mergeQuota(result.quota);
    saveDesign(proj.id, result.design);
    if (!regenerate) proj.chat = [];
    saveChat(proj.id, { designId: result.design.id, messages: proj.chat });
    persist(proj);
    void proj.sync.flush();
    if (current === proj) {
      nextMode = regenerate ? "regenerate" : "new";
      await navigate(workspaceHash(proj.id));
    }
    toast(`${brand.assistant.name} ha terminado la cocina ${layoutPhrase(result.design.brief.layout)}.`, "success");
  } catch (err) {
    if (controller.signal.aborted) {
      toast("Has cancelado el diseño. No se ha descontado de los diseños del día.", "info");
    } else if (err instanceof ApiError && (err.kind === "login_required" || err.kind === "must_change_password")) {
      // El aviso de sesión ya lleva a la pantalla correspondiente (api.ts). El formulario está guardado.
    } else if (err instanceof ApiError) {
      if (err.fields.length) {
        if (regenerate && current === proj) await navigate(designHash(proj.id));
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

/* ---------- Espacio de trabajo ---------- */
function ensureWorkspace() {
  workspace ??= createWorkspace(workspaceRoot, {
    onEdit: () => {
      if (current) location.hash = designHash(current.id);
    },
    onRegenerate: () => void generate(formRequest(), true),
    onDesignChange: (design) => {
      const proj = current;
      if (!proj) return;
      proj.design = design;
      saveDesign(proj.id, design);
      saveChat(proj.id, { designId: design.id, messages: proj.chat });
      syncRequest(proj, design);
      persist(proj);
    },
    onChatChange: (messages) => {
      if (!current) return;
      current.chat = messages;
      saveChat(current.id, { designId: current.design?.id, messages });
    },
    onQuotaChange: (q) => {
      quota = q;
    },
    // Lee siempre el proyecto abierto en ese momento (el espacio de trabajo se reutiliza entre proyectos).
    getProjectInfo: () => {
      const p = getCurrentProject();
      return p ? { title: p.title, client: p.client } : null;
    },
    announce,
  });
  return workspace;
}

/** Si Nova o los acabados cambian distribución, electrodomésticos o materiales, «Editar datos» debe reflejarlo. */
function syncRequest(proj: OpenProject, design: KitchenDesign) {
  const req = formRequest();
  const next: DesignRequest = {
    ...req,
    brief: { ...req.brief, layout: design.brief.layout, appliances: structuredClone(design.brief.appliances) },
    materials: { ...design.materials },
  };
  if (JSON.stringify(next) === JSON.stringify(req)) return;
  saveRequest(proj.id, next);
  proj.pendingRequest = next;
}

async function showWorkspace(seq: number) {
  const proj = current;
  const design = proj?.design;
  if (!proj || !design) return;
  const ws = ensureWorkspace();
  showView("workspace");
  document.title = `${proj.title} · ${brand.productName}`;
  window.scrollTo({ top: 0 });
  quota ??= await fetchQuota();
  if (seq !== navSeq) return;
  const first = workspaceProjectId !== proj.id;
  const mode: ShowMode = first ? "new" : (nextMode ?? "restore");
  nextMode = null;
  workspaceProjectId = proj.id;
  await ws.show(design, quota, mode);
  if (first && proj.chat.length) ws.restoreChat(proj.chat);
  ws.focusTitle();
}

function showDesigner() {
  const proj = current;
  if (!proj) return;
  showView("designer");
  document.title = `Diseño · ${proj.title} · ${brand.productName}`;
  qs("#designer-title").textContent = `Diseña la cocina de ${proj.client.name}`;
  qs("[data-designer-lead]").textContent = `${brand.assistant.title}. Rellena los cuatro pasos; los valores por defecto ya son razonables.`;
  if (proj.pendingRequest) {
    wizard.setRequest(proj.pendingRequest);
    proj.pendingRequest = null;
  }
  window.scrollTo({ top: 0 });
  qs<HTMLElement>("#designer-title").focus({ preventScroll: true });
}

/* ---------- Proyectos ---------- */
let listSeq = 0;
async function loadProjects(q = projectsView.getQuery()) {
  const seq = ++listSeq;
  projectsView.setLoading();
  try {
    const data = await listProjects(q);
    if (seq === listSeq) projectsView.setData(data, q);
  } catch (err) {
    if (seq !== listSeq || (err instanceof ApiError && err.kind === "login_required")) return;
    projectsView.setError(err instanceof ApiError ? err.message : "No hemos podido cargar los proyectos.");
  }
}

const projectsView = createProjectsView(projectsRoot, {
  onNew: () =>
    openClientDialog({
      mode: "create",
      onSubmit: async ({ title, client }) => {
        const p = await createProject(buildSaveBody({ title, status: "borrador", client, design: null }));
        void navigate(designHash(p.id));
      },
    }),
  onEditClient: (p) => void editClientFromList(p),
  onDuplicate: (p) => void duplicateProject(p),
  onDelete: (p) => void removeProject(p),
  onSearch: (q) => void loadProjects(q),
});

/** Los datos de la lista son ligeros: para editar o duplicar se pide el proyecto completo. */
async function fetchFull(p: ProjectSummary): Promise<ProjectFull | null> {
  try {
    return await getProject(p.id);
  } catch (err) {
    if (!(err instanceof ApiError && err.kind === "login_required")) toast(err instanceof ApiError ? err.message : "No hemos podido abrir el proyecto.", "error");
    return null;
  }
}

async function editClientFromList(p: ProjectSummary) {
  const full = await fetchFull(p);
  if (!full) return;
  openClientDialog({
    mode: "edit",
    initial: { title: full.title, client: full.client },
    onSubmit: async ({ title, client }) => {
      await updateProject(full.id, buildSaveBody({ title: title || `Cocina de ${client.name}`, status: full.status, client, design: full.design }));
      toast("Datos del cliente guardados.", "success");
      void loadProjects();
    },
  });
}

async function duplicateProject(p: ProjectSummary) {
  const full = await fetchFull(p);
  if (!full) return;
  try {
    await createProject(buildSaveBody({ title: `${full.title} (copia)`.slice(0, 120), status: "borrador", client: full.client, design: full.design }));
    toast(`Proyecto duplicado: «${full.title} (copia)».`, "success");
    void loadProjects();
  } catch (err) {
    if (!(err instanceof ApiError && err.kind === "login_required")) toast(err instanceof ApiError ? err.message : "No hemos podido duplicar el proyecto.", "error");
  }
}

async function removeProject(p: ProjectSummary) {
  const ok = await confirmDialog({
    title: `¿Borrar «${p.title}»?`,
    message: `Se eliminará la cocina de ${p.client.name} con todo su diseño. No se puede deshacer.`,
    confirmLabel: "Borrar proyecto",
    danger: true,
  });
  if (!ok) return;
  try {
    await deleteProject(p.id);
    forgetProject(p.id);
    toast("Proyecto borrado.", "info");
    await loadProjects();
    projectsView.focusHeading();
  } catch (err) {
    if (!(err instanceof ApiError && err.kind === "login_required")) toast(err instanceof ApiError ? err.message : "No hemos podido borrar el proyecto.", "error");
  }
}

function editCurrentClient() {
  const proj = current;
  if (!proj) return;
  openClientDialog({
    mode: "edit",
    initial: { title: proj.title, client: proj.client },
    onSubmit: async ({ title, client }) => {
      const prev = { title: proj.title, client: proj.client };
      proj.title = title || `Cocina de ${client.name}`;
      proj.client = client;
      syncContext(proj);
      persist(proj);
      if (!(await proj.sync.flush())) {
        // El servidor ha rechazado los datos: se vuelve a los anteriores para no bloquear el guardado automático.
        proj.title = prev.title;
        proj.client = prev.client;
        syncContext(proj);
        throw proj.sync.getError() ?? new ApiError("No hemos podido guardar los datos del cliente.");
      }
      toast("Datos del cliente guardados.", "success");
    },
  });
}

/* ---------- Rutas ---------- */
/** Cambia de ruta desde el código (con entrada en el historial, o sustituyendo la actual) y pinta la vista. */
function navigate(hash: string, replace = false): Promise<void> {
  if (location.hash !== hash) {
    if (replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
  }
  return renderRoute();
}

async function renderRoute() {
  const s = auth.get();
  const seq = ++navSeq;
  if (s.status === "unknown") return;
  if (s.status !== "user" || s.mustChange) {
    document.title = baseTitle;
    showView("login");
    if (s.status === "anon") authFlow.focusLogin();
    return;
  }
  const route = parseHash(location.hash);
  if (route.name === "projects") {
    if (location.hash !== PROJECTS_HASH && location.hash !== "") history.replaceState(null, "", PROJECTS_HASH);
    await leaveProject();
    if (seq !== navSeq) return;
    const was = view;
    document.title = `Proyectos · ${brand.productName}`;
    showView("projects");
    window.scrollTo({ top: 0 });
    if (was !== "projects") projectsView.focusHeading();
    await loadProjects();
    return;
  }
  if (current?.id !== route.id) {
    await leaveProject();
    if (seq !== navSeq) return;
    showView("loading");
    const ok = await openProject(route.id);
    if (seq !== navSeq) return;
    if (!ok) {
      if (auth.get().status === "user") await navigate(PROJECTS_HASH, true);
      return;
    }
  }
  if (route.name === "workspace") {
    if (!current?.design) return void (await navigate(designHash(route.id), true));
    await showWorkspace(seq);
  } else {
    showDesigner();
  }
}

window.addEventListener("hashchange", () => void renderRoute());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") workspace?.resize();
});

void authFlow.init();
