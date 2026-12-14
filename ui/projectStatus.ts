import { PROJECT_STATUS_IDS, type ProjectStatusId } from "../schema/project";

export { PROJECT_STATUS_IDS };
export type { ProjectStatusId };

export const STATUS_LABELS: Record<ProjectStatusId, string> = {
  borrador: "Borrador",
  presentado: "Presentado",
  aceptado: "Aceptado",
  descartado: "Descartado",
};

export function isStatus(v: unknown): v is ProjectStatusId {
  return typeof v === "string" && (PROJECT_STATUS_IDS as readonly string[]).includes(v);
}

export const statusLabel = (s: string) => (isStatus(s) ? STATUS_LABELS[s] : "Borrador");
