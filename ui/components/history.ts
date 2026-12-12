/**
 * Pila de deshacer y rehacer en memoria. Pura (sin DOM) para poder probarla.
 * `push(actual)` se llama justo ANTES de aplicar un cambio y guarda el estado previo.
 */
export interface History<T> {
  push(current: T): void;
  undo(current: T): T | null;
  redo(current: T): T | null;
  clear(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export function createHistory<T>(max = 10): History<T> {
  let past: T[] = [];
  let future: T[] = [];
  return {
    push(current) {
      past.push(current);
      if (past.length > max) past = past.slice(past.length - max);
      future = [];
    },
    undo(current) {
      const prev = past.pop();
      if (prev === undefined) return null;
      future.push(current);
      return prev;
    },
    redo(current) {
      const next = future.pop();
      if (next === undefined) return null;
      past.push(current);
      return next;
    },
    clear() {
      past = [];
      future = [];
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}
