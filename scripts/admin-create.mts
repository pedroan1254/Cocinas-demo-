/**
 * Crea un administrador.  Uso: npm run admin:create -- --email x@y.es --password '...'
 * Lee DATA_DIR del entorno (y de .env si existe, con --env-file-if-exists).
 */
import { resolve } from "node:path";
import { openDb } from "../api/db";
import { Store } from "../api/db/store";
import { hashPassword, passwordProblem } from "../api/security/password";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const email = arg("email")?.trim().toLowerCase();
const password = arg("password");
if (!email || !/^\S+@\S+\.\S+$/.test(email) || !password) {
  console.error("Uso: npm run admin:create -- --email correo@dominio.es --password '<mínimo 10 caracteres>'");
  process.exit(1);
}
const problem = passwordProblem(password);
if (problem) {
  console.error(problem);
  process.exit(1);
}
const store = new Store(openDb(resolve(process.env.DATA_DIR || "data", "app.db")));
if (store.findAdminByEmail(email)) {
  console.error("Ya existe un administrador con ese correo. Usa admin:reset-password para cambiar su contraseña.");
  process.exit(1);
}
store.createAdmin(email, await hashPassword(password));
console.log(`Administrador creado: ${email}`);
