/** Restablece la contraseña de un admin y cierra sus sesiones.  Uso: npm run admin:reset-password -- --email x --password y */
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
if (!email || !password) {
  console.error("Uso: npm run admin:reset-password -- --email correo@dominio.es --password '<mínimo 10 caracteres>'");
  process.exit(1);
}
const problem = passwordProblem(password);
if (problem) {
  console.error(problem);
  process.exit(1);
}
const store = new Store(openDb(resolve(process.env.DATA_DIR || "data", "app.db")));
const admin = store.findAdminByEmail(email);
if (!admin) {
  console.error("No existe ningún administrador con ese correo.");
  process.exit(1);
}
store.setAdminPassword(admin.id, await hashPassword(password));
store.deleteSubjectSessions("admin", admin.id);
console.log(`Contraseña restablecida para ${email}. Sus sesiones se han cerrado.`);
