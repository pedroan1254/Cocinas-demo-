/**
 * Guardado automático de un proyecto en el servidor: espera un poco tras el último cambio,
 * nunca lanza dos peticiones a la vez y, si falla, conserva el cambio para el siguiente intento.
 * Sin DOM: se prueba con temporizadores falsos.
 */
import { ApiError } from "./api";

export type SyncState = "idle" | "saving" | "saved" | "offline" | "error";

export interface ProjectSyncOptions {
  /** Envía el estado actual del proyecto. Debe lanzar si falla. */
  save: () => Promise<void>;
  onState: (state: SyncState, error?: Error) => void;
  /** Espera tras el último cambio (ms). */
  delay?: number;
}

export function createProjectSync(opts: ProjectSyncOptions) {
  const delay = opts.delay ?? 1500;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let running: Promise<void> | null = null;
  let state: SyncState = "idle";
  let lastError: Error | undefined;
  let disposed = false;

  const set = (s: SyncState, err?: Error) => {
    state = s;
    lastError = err;
    opts.onState(s, err);
  };

  function run(): Promise<void> {
    if (running) return running;
    if (!dirty) return Promise.resolve();
    running = (async () => {
      try {
        while (dirty) {
          dirty = false;
          set("saving");
          try {
            await opts.save();
          } catch (e) {
            dirty = true;
            const err = e instanceof Error ? e : new Error(String(e));
            set(err instanceof ApiError && err.status === 0 ? "offline" : "error", err);
            return;
          }
        }
        set("saved");
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    /** Hay un cambio: se enviará tras la espera. */
    schedule() {
      if (disposed) return;
      dirty = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, delay);
    },
    /** Envía ya lo pendiente y espera a que termine. `true` si no queda nada sin guardar. */
    async flush(): Promise<boolean> {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (running) await running;
      await run();
      return !dirty;
    },
    /** Reintenta lo pendiente (al recuperar la conexión). */
    retry() {
      if (dirty) {
        if (timer) clearTimeout(timer);
        timer = null;
        void run();
      }
    },
    isDirty: () => dirty,
    getState: () => state,
    getError: () => lastError,
    /** Deja de programar cambios nuevos (lo que ya esté en curso termina). */
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export type ProjectSync = ReturnType<typeof createProjectSync>;

export const SYNC_TEXT: Record<SyncState, string> = {
  idle: "",
  saving: "Guardando…",
  saved: "Guardado",
  offline: "Sin conexión: guardado en este equipo",
  error: "No se ha podido guardar: guardado en este equipo",
};
