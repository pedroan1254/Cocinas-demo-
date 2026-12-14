/**
 * Proyecto abierto en este momento. Lo actualiza `main.ts`; lo lee el PDF
 * (y cualquier otro módulo) sin depender de la interfaz.
 */
export interface CurrentProject {
  id: string;
  title: string;
  status: string;
  client: { name: string; phone: string | null; email: string | null; address: string | null };
}

let current: CurrentProject | null = null;

export function getCurrentProject(): CurrentProject | null {
  return current ? { ...current, client: { ...current.client } } : null;
}

export function setCurrentProject(p: CurrentProject | null) {
  current = p ? { ...p, client: { ...p.client } } : null;
}
