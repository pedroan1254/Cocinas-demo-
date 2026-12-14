import { KitchenDesignSchema, type KitchenDesign } from "../schema/design";
import { estimateQuote } from "../quote";
import { projectsJson } from "./api";
import { getPricing } from "./pricingContext";
import { isStatus, type ProjectStatusId } from "./projectStatus";

/** Datos del cliente tal y como los devuelve el servidor (`null` = vacío). */
export interface ClientData {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
}

export interface ProjectSummary {
  id: string;
  title: string;
  client: { name: string; phone: string | null; email: string | null };
  hasDesign: boolean;
  designSummary: string;
  quoteTotal: number | null;
  status: ProjectStatusId;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFull {
  id: string;
  title: string;
  client: ClientData;
  design: KitchenDesign | null;
  quoteTotal: number | null;
  status: ProjectStatusId;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectList {
  projects: ProjectSummary[];
  total: number;
  max: number;
}

/** Lo que el formulario de ficha edita. Los campos vacíos son cadenas vacías. */
export interface ClientForm {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);

export function toSummary(raw: unknown): ProjectSummary | null {
  const r = raw as Record<string, any> | null;
  if (!r || typeof r.id !== "string") return null;
  return {
    id: r.id,
    title: str(r.title),
    client: { name: str(r.client?.name), phone: strOrNull(r.client?.phone), email: strOrNull(r.client?.email) },
    hasDesign: r.hasDesign === true,
    designSummary: str(r.designSummary),
    quoteTotal: typeof r.quoteTotal === "number" ? r.quoteTotal : null,
    status: isStatus(r.status) ? r.status : "borrador",
    createdAt: str(r.createdAt),
    updatedAt: str(r.updatedAt),
  };
}

export function toProject(raw: unknown): ProjectFull | null {
  const r = raw as Record<string, any> | null;
  const base = toSummary(raw);
  if (!r || !base) return null;
  const design = KitchenDesignSchema.safeParse(r.design);
  return {
    id: base.id,
    title: base.title,
    client: { name: base.client.name, phone: base.client.phone, email: base.client.email, address: strOrNull(r.client?.address), notes: strOrNull(r.client?.notes) },
    design: design.success ? design.data : null,
    quoteTotal: base.quoteTotal,
    status: base.status,
    createdAt: base.createdAt,
    updatedAt: base.updatedAt,
  };
}

/** Cuerpo de POST/PUT. Los textos vacíos se omiten; el total orientativo sale del diseño. */
export function buildSaveBody(p: { title: string; status: ProjectStatusId; client: ClientData; design: KitchenDesign | null }) {
  const client: Record<string, unknown> = { name: p.client.name, privacyInformed: true };
  for (const k of ["phone", "email", "address", "notes"] as const) if (p.client[k]) client[k] = p.client[k];
  return {
    title: p.title,
    client,
    design: p.design,
    quoteTotal: p.design ? Math.round(estimateQuote(p.design, undefined, getPricing()).total * 100) / 100 : null,
    status: p.status,
  };
}

export const clientFromForm = (f: ClientForm): ClientData => ({
  name: f.name.trim(),
  phone: f.phone.trim() || null,
  email: f.email.trim() || null,
  address: f.address.trim() || null,
  notes: f.notes.trim() || null,
});

export async function listProjects(q: string): Promise<ProjectList> {
  const body = (await projectsJson("GET", q ? `/api/projects?q=${encodeURIComponent(q)}` : "/api/projects")) as Record<string, any>;
  const projects = (Array.isArray(body.projects) ? body.projects : []).map(toSummary).filter((p): p is ProjectSummary => p !== null);
  return { projects, total: typeof body.total === "number" ? body.total : projects.length, max: typeof body.max === "number" ? body.max : 200 };
}

export async function getProject(id: string): Promise<ProjectFull> {
  const body = (await projectsJson("GET", `/api/projects/${encodeURIComponent(id)}`)) as { project?: unknown };
  const p = toProject(body.project);
  if (!p) throw new Error("Proyecto no válido");
  return p;
}

export async function createProject(body: ReturnType<typeof buildSaveBody>): Promise<ProjectFull> {
  const res = (await projectsJson("POST", "/api/projects", body)) as { project?: unknown };
  const p = toProject(res.project);
  if (!p) throw new Error("Proyecto no válido");
  return p;
}

export async function updateProject(id: string, body: ReturnType<typeof buildSaveBody>): Promise<ProjectFull> {
  const res = (await projectsJson("PUT", `/api/projects/${encodeURIComponent(id)}`, body)) as { project?: unknown };
  const p = toProject(res.project);
  if (!p) throw new Error("Proyecto no válido");
  return p;
}

export async function deleteProject(id: string): Promise<void> {
  await projectsJson("DELETE", `/api/projects/${encodeURIComponent(id)}`);
}
