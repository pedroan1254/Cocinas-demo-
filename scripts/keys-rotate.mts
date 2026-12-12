/**
 * Rota DATA_ENCRYPTION_KEY: vuelve a cifrar las claves de IA de todas las tiendas.
 * Uso: OLD_KEY=<64 hex actual> NEW_KEY=<64 hex nueva> npm run keys:rotate
 * Haz antes una copia de data/app.db. Después, pon NEW_KEY en DATA_ENCRYPTION_KEY y reinicia.
 */
import { resolve } from "node:path";
import { openDb, transaction } from "../api/db";
import { decryptSecret, encryptSecret } from "../api/security/secrets";

const hex = /^[0-9a-fA-F]{64}$/;
const { OLD_KEY, NEW_KEY } = process.env;
if (!OLD_KEY || !NEW_KEY || !hex.test(OLD_KEY) || !hex.test(NEW_KEY) || OLD_KEY.toLowerCase() === NEW_KEY.toLowerCase()) {
  console.error("Define OLD_KEY y NEW_KEY (64 caracteres hexadecimales cada una, distintas).");
  process.exit(1);
}
const oldKey = Buffer.from(OLD_KEY, "hex");
const newKey = Buffer.from(NEW_KEY, "hex");
const db = openDb(resolve(process.env.DATA_DIR || "data", "app.db"));
const rows = db.prepare("SELECT id, ai_key_enc FROM tenants WHERE ai_key_enc IS NOT NULL").all() as { id: string; ai_key_enc: string }[];

// Se descifra todo antes de escribir nada: si alguna clave no coincide, no se toca la base.
const rotated = rows.map((r) => ({ id: r.id, enc: encryptSecret(decryptSecret(r.ai_key_enc, oldKey), newKey) }));
transaction(db, () => {
  const upd = db.prepare("UPDATE tenants SET ai_key_enc = ? WHERE id = ?");
  for (const r of rotated) upd.run(r.enc, r.id);
});
console.log(`Claves re-cifradas: ${rotated.length}. Ahora usa NEW_KEY como DATA_ENCRYPTION_KEY y reinicia el servidor.`);
