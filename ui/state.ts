import { DEFAULT_STANDARD_VALUES, KitchenDesignSchema, type KitchenDesign } from "../schema/design";
import { DesignRequestSchema, type DesignRequest } from "../schema/request";
import type { ChatMessage } from "./components/chat";

const PREFIX = "cocina:p:";
const CHAT_MAX_SAVED = 100;

export type StateKind = "formulario" | "diseno" | "chat" | "pendiente";

/** Clave de almacenamiento de un dato de un proyecto: cada proyecto tiene las suyas y nunca se mezclan. */
export function stateKey(kind: StateKind, projectId: string): string {
  return `${PREFIX}${projectId}:${kind}:v1`;
}

/** Valores iniciales: una cocina tipo de 3,6 × 2,6 m con ventana y puerta. */
export function defaultRequest(): DesignRequest {
  return {
    room: {
      length: 360,
      width: 260,
      height: 260,
      openings: [
        { id: "hueco-1", wall: "A", kind: "window", offset: 130, width: 100, height: 110, sill: 105 },
        { id: "hueco-2", wall: "C", kind: "door", offset: 40, width: 80, height: 210, sill: 0 },
      ],
      utilities: {
        water: { wall: "A", offset: 180 },
        drain: { wall: "A", offset: 185 },
        extraction: { wall: "A", offset: 300 },
      },
    },
    standards: structuredClone(DEFAULT_STANDARD_VALUES),
    brief: {
      layout: "lineal",
      appliances: {
        fridge: "integrated",
        oven: "under-counter",
        hob: "induction",
        hood: true,
        dishwasher: true,
        microwave: "upper",
        sink: "single",
      },
      budget: "6000-10000",
      comments: "",
    },
    materials: {
      front: "blanco-roto",
      doorStyle: "lisa",
      handle: "barra-negra",
      countertop: "cuarzo-blanco",
      floor: "roble-claro",
      tile: "metro-blanco",
    },
  };
}

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento lleno o desactivado: no es crítico */
  }
}

/** Petición del formulario del proyecto, o `null` si no hay ninguna guardada. */
export function loadRequest(projectId: string): DesignRequest | null {
  const saved = DesignRequestSchema.safeParse(read(stateKey("formulario", projectId)));
  return saved.success ? saved.data : null;
}

export function saveRequest(projectId: string, req: DesignRequest) {
  write(stateKey("formulario", projectId), req);
}

/** Reconstruye el formulario a partir de un diseño (proyecto abierto desde otro equipo). */
export function requestFromDesign(design: KitchenDesign | null): DesignRequest | null {
  if (!design) return null;
  const parsed = DesignRequestSchema.safeParse({ room: design.room, standards: design.standards, brief: design.brief, materials: design.materials });
  return parsed.success ? parsed.data : null;
}

export function loadDesign(projectId: string): KitchenDesign | null {
  const saved = KitchenDesignSchema.safeParse(read(stateKey("diseno", projectId)));
  return saved.success ? saved.data : null;
}

export function saveDesign(projectId: string, design: KitchenDesign) {
  write(stateKey("diseno", projectId), design);
}

/** Marca de «hay cambios sin enviar al servidor»: al reabrir el proyecto manda la copia local. */
export function markPending(projectId: string) {
  write(stateKey("pendiente", projectId), Date.now());
}
export function clearPending(projectId: string) {
  try {
    localStorage.removeItem(stateKey("pendiente", projectId));
  } catch {
    /* sin acceso */
  }
}
export const hasPending = (projectId: string) => read(stateKey("pendiente", projectId)) != null;

export interface StoredChat {
  designId?: string;
  messages: ChatMessage[];
}

/** Chat guardado, validado a mano (el almacenamiento puede haberse tocado). */
export function loadChat(projectId: string): StoredChat | null {
  const raw = read(stateKey("chat", projectId)) as { designId?: unknown; messages?: unknown } | null;
  if (!raw || !Array.isArray(raw.messages)) return null;
  const messages: ChatMessage[] = [];
  for (const m of raw.messages.slice(-CHAT_MAX_SAVED) as Record<string, unknown>[]) {
    if (!m || typeof m.id !== "string" || typeof m.text !== "string") continue;
    if (m.role !== "user" && m.role !== "nova") continue;
    messages.push({ id: m.id, role: m.role, text: m.text.slice(0, 4000), ...(m.changed === true ? { changed: true } : {}) });
  }
  return { designId: typeof raw.designId === "string" ? raw.designId : undefined, messages };
}

export function saveChat(projectId: string, chat: StoredChat) {
  write(stateKey("chat", projectId), { designId: chat.designId, messages: chat.messages.slice(-CHAT_MAX_SAVED) });
}

/** Borra la copia local de los proyectos (al cerrar sesión) y los datos de la versión anterior, sin proyectos. */
export function clearAllLocal() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(PREFIX) || /^cocina:(formulario|diseno|chat):v1$/.test(k))) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sin acceso */
  }
}

/** Borra la copia local de un proyecto (al borrarlo). */
export function forgetProject(projectId: string) {
  try {
    for (const kind of ["formulario", "diseno", "chat", "pendiente"] as const) localStorage.removeItem(stateKey(kind, projectId));
  } catch {
    /* sin acceso */
  }
}
