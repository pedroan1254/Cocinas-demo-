import type { ServerConfig } from "../env";
import type { TenantRow } from "../db/store";
import { log } from "../log";
import { decryptSecret } from "../security/secrets";
import { createAiModel, createDemoModel, type LayoutModel } from "./model";

export type AiModelBuilder = (cfg: ServerConfig["ai"]) => LayoutModel;

export interface TenantModels {
  /** Modelo de IA de la tienda: con su clave y su modelo. null si no tiene clave y no hay modo demostración. */
  getModelForTenant(tenant: TenantRow): LayoutModel | null;
  /** Olvida el modelo en caché (al cambiar la clave o el modelo, o al borrar la tienda). */
  invalidate(tenantId: string): void;
  /** Nombre de modelo que se registra en el uso (solo servidor). */
  modelNameFor(tenant: TenantRow): string;
}

/**
 * Fábrica con caché por tienda. La huella (texto cifrado de la clave + modelo) cambia al sustituir
 * la clave o el modelo, así que la caché se invalida sola; `invalidate` lo hace explícito.
 * `build` se puede inyectar en los tests.
 */
export function createTenantModels(config: ServerConfig, build: AiModelBuilder = (cfg) => createAiModel(cfg)): TenantModels {
  const demo = createDemoModel();
  const cache = new Map<string, { fingerprint: string; model: LayoutModel }>();

  return {
    getModelForTenant(tenant) {
      if (!tenant.aiKeyEnc) {
        cache.delete(tenant.id);
        return config.ai.demoMode ? demo : null;
      }
      const fingerprint = `${tenant.aiKeyEnc}|${tenant.aiModel ?? ""}`;
      const hit = cache.get(tenant.id);
      if (hit && hit.fingerprint === fingerprint) return hit.model;
      let apiKey: string;
      try {
        apiKey = decryptSecret(tenant.aiKeyEnc, config.encryptionKey);
      } catch {
        log("error", "tenant_key_undecryptable", { tenantId: tenant.id });
        return null;
      }
      const model = build({ ...config.ai, apiKey, model: tenant.aiModel ?? config.ai.model });
      cache.set(tenant.id, { fingerprint, model });
      return model;
    },
    invalidate(tenantId) {
      cache.delete(tenantId);
    },
    modelNameFor(tenant) {
      return tenant.aiModel ?? config.ai.model;
    },
  };
}
