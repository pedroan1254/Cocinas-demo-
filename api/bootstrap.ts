import type { Store } from "./db/store";
import type { ServerConfig } from "./env";
import { log } from "./log";
import { hashPassword, passwordProblem } from "./security/password";

/** Crea el primer admin desde ADMIN_BOOTSTRAP_* solo si no existe ninguno. Nunca registra la contraseña. */
export async function bootstrapAdmin(store: Store, config: ServerConfig): Promise<boolean> {
  const boot = config.adminBootstrap;
  if (!boot || store.countAdmins() > 0) return false;
  const problem = passwordProblem(boot.password);
  if (problem) {
    log("error", "admin_bootstrap_failed", { message: `ADMIN_BOOTSTRAP_PASSWORD: ${problem}` });
    return false;
  }
  store.createAdmin(boot.email.toLowerCase(), await hashPassword(boot.password));
  log("info", "admin_bootstrap_created", { email: boot.email.toLowerCase() });
  return true;
}
