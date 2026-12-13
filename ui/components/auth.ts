import type { SessionInfo } from "../api";

/** Estado de la sesión de tienda en el navegador. `unknown` = aún no se ha consultado /me. */
export interface AuthState {
  status: "unknown" | "anon" | "user";
  tenantName: string;
  username: string;
  mustChange: boolean;
}

type Listener = (state: AuthState) => void;

const UNKNOWN: AuthState = { status: "unknown", tenantName: "", username: "", mustChange: false };
const ANON: AuthState = { status: "anon", tenantName: "", username: "", mustChange: false };

/**
 * Almacén mínimo de la sesión: estado, suscripciones y la acción pendiente
 * (lo que el usuario intentaba hacer cuando se le pidió acceder). Sin DOM.
 */
export function createAuthStore() {
  let state: AuthState = UNKNOWN;
  let pending: (() => void) | null = null;
  const listeners = new Set<Listener>();

  const set = (next: AuthState) => {
    state = next;
    listeners.forEach((fn) => fn(state));
  };

  return {
    get: () => state,
    subscribe(fn: Listener) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setUser(info: SessionInfo) {
      set({ status: "user", tenantName: info.tenantName, username: info.username, mustChange: info.mustChangePassword });
    },
    setAnon() {
      set(ANON);
    },
    passwordChanged() {
      if (state.status === "user") set({ ...state, mustChange: false });
    },
    /** ¿Se puede pedir un diseño ya? Con la sesión sin consultar se deja intentar: lo decidirá el servidor. */
    canDesign: () => state.status === "unknown" || (state.status === "user" && !state.mustChange),
    /** Guarda la acción que debe reanudarse al terminar el acceso (la última pedida gana). */
    setPending(fn: () => void) {
      pending = fn;
    },
    clearPending() {
      pending = null;
    },
    /** Devuelve la acción pendiente y la olvida. */
    takePending() {
      const fn = pending;
      pending = null;
      return fn;
    },
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

/** Almacén único de la aplicación. */
export const auth = createAuthStore();

/** Texto accesible del estado de la sesión (cabecera y avisos). */
export const signedInAs = (tenantName: string) => `Sesión iniciada como ${tenantName}`;
