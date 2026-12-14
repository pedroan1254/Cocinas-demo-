import { z } from "zod";
import { Router } from "express";
import { ProjectSaveSchema } from "../../schema/project";
import type { ProjectInput, ProjectRow } from "../db/store";
import { log } from "../log";
import { MESSAGES } from "../messages";
import { summarizeDesign } from "../projects/summary";
import { validationError, type Ctx } from "./context";

const QuerySchema = z.object({ q: z.string().trim().max(80).optional() });

/** Proyectos de clientes de la empresa. Se monta tras `requireTenant`: cada empresa solo ve los suyos. */
export function projectsRouter(ctx: Ctx) {
  const r = Router();
  const { store, config } = ctx;

  const base = (p: ProjectRow) => ({
    id: p.id,
    title: p.title,
    client: { name: p.clientName, phone: p.clientPhone, email: p.clientEmail, address: p.clientAddress, notes: p.clientNotes },
    privacyInformedAt: new Date(p.privacyInformedAt).toISOString(),
    hasDesign: p.hasDesign,
    designSummary: p.designSummary,
    quoteTotal: p.quoteTotal,
    status: p.status,
    createdAt: new Date(p.createdAt).toISOString(),
    updatedAt: new Date(p.updatedAt).toISOString(),
  });
  /** Elemento de la lista: ligero (sin notas, dirección ni diseño). */
  const light = (p: ProjectRow) => {
    const { client, ...rest } = base(p);
    return { ...rest, client: { name: client.name, phone: client.phone, email: client.email } };
  };
  const full = (p: ProjectRow) => ({ ...base(p), design: p.designJson ? JSON.parse(p.designJson) : null });

  const toInput = (d: z.infer<typeof ProjectSaveSchema>): ProjectInput => ({
    title: d.title ?? `Cocina de ${d.client.name}`,
    clientName: d.client.name,
    clientPhone: d.client.phone ?? null,
    clientEmail: d.client.email ?? null,
    clientAddress: d.client.address ?? null,
    clientNotes: d.client.notes ?? null,
    designJson: d.design ? JSON.stringify(d.design) : null,
    designSummary: d.design ? summarizeDesign(d.design) : "",
    quoteTotal: d.quoteTotal ?? null,
    status: d.status,
  });

  const tenantId = (res: import("express").Response) => res.locals.auth!.tenant.id;
  const notFound = (res: import("express").Response) => res.status(404).json({ error: MESSAGES.projectNotFound });

  r.get("/", (req, res) => {
    const parsed = QuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const tid = tenantId(res);
    res.json({ projects: store.listProjects(tid, { q: parsed.data.q || undefined }).map(light), total: store.countProjects(tid), max: config.limits.projectsPerTenant });
  });

  r.get("/:id", (req, res) => {
    const p = store.getProject(tenantId(res), String(req.params.id));
    if (!p) return notFound(res);
    res.json({ project: full(p) });
  });

  r.post("/", (req, res) => {
    const parsed = ProjectSaveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const tid = tenantId(res);
    if (store.countProjects(tid) >= config.limits.projectsPerTenant) {
      log("warn", "project_limit", { tenantId: tid });
      res.status(429).json({ error: MESSAGES.projectLimit });
      return;
    }
    try {
      const p = store.createProject(tid, toInput(parsed.data));
      log("info", "project_created", { tenantId: tid, projectId: p.id });
      res.status(201).json({ project: full(p) });
    } catch (err) {
      log("error", "project_save_failed", { tenantId: tid, name: (err as Error).name });
      res.status(500).json({ error: MESSAGES.projectSaveFailed });
    }
  });

  r.put("/:id", (req, res) => {
    const parsed = ProjectSaveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const tid = tenantId(res);
    const p = store.updateProject(tid, String(req.params.id), toInput(parsed.data));
    if (!p) return notFound(res);
    log("info", "project_updated", { tenantId: tid, projectId: p.id });
    res.json({ project: full(p) });
  });

  r.delete("/:id", (req, res) => {
    const tid = tenantId(res);
    if (!store.deleteProject(tid, String(req.params.id))) return notFound(res);
    log("info", "project_deleted", { tenantId: tid, projectId: String(req.params.id) });
    res.json({ ok: true });
  });

  return r;
}
