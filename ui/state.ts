import { DEFAULT_STANDARD_VALUES, KitchenDesignSchema, type KitchenDesign } from "../schema/design";
import { DesignRequestSchema, type DesignRequest } from "../schema/request";
import type { ChatMessage } from "./components/chat";

const FORM_KEY = "cocina:formulario:v1";
const DESIGN_KEY = "cocina:diseno:v1";
const CHAT_KEY = "cocina:chat:v1";
const CHAT_MAX_SAVED = 100;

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

export function loadRequest(): DesignRequest {
  const saved = DesignRequestSchema.safeParse(read(FORM_KEY));
  return saved.success ? saved.data : defaultRequest();
}

export function saveRequest(req: DesignRequest) {
  write(FORM_KEY, req);
}

export function loadDesign(): KitchenDesign | null {
  const saved = KitchenDesignSchema.safeParse(read(DESIGN_KEY));
  return saved.success ? saved.data : null;
}

export function saveDesign(design: KitchenDesign) {
  write(DESIGN_KEY, design);
}

export interface StoredChat {
  designId?: string;
  messages: ChatMessage[];
}

/** Chat guardado, validado a mano (el almacenamiento puede haberse tocado). */
export function loadChat(): StoredChat | null {
  const raw = read(CHAT_KEY) as { designId?: unknown; messages?: unknown } | null;
  if (!raw || !Array.isArray(raw.messages)) return null;
  const messages: ChatMessage[] = [];
  for (const m of raw.messages.slice(-CHAT_MAX_SAVED) as Record<string, unknown>[]) {
    if (!m || typeof m.id !== "string" || typeof m.text !== "string") continue;
    if (m.role !== "user" && m.role !== "nova") continue;
    messages.push({ id: m.id, role: m.role, text: m.text.slice(0, 4000), ...(m.changed === true ? { changed: true } : {}) });
  }
  return { designId: typeof raw.designId === "string" ? raw.designId : undefined, messages };
}

export function saveChat(chat: StoredChat) {
  write(CHAT_KEY, { designId: chat.designId, messages: chat.messages.slice(-CHAT_MAX_SAVED) });
}

export function clearSaved() {
  try {
    localStorage.removeItem(FORM_KEY);
    localStorage.removeItem(DESIGN_KEY);
    localStorage.removeItem(CHAT_KEY);
  } catch {
    /* sin acceso */
  }
}
