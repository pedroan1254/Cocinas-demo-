#!/usr/bin/env node
/**
 * Comprueba que el frontend compilado no menciona al proveedor de IA ni a sus
 * modelos. Recorre la carpeta indicada (por defecto dist/), revisa el contenido
 * de los archivos de texto y los nombres de todos los archivos, y termina con
 * código 1 si encuentra alguna coincidencia (lo que hace fallar `npm run build`).
 *
 * Uso: node scripts/check-brand-leaks.mjs [carpeta]
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "dist");

/** Términos prohibidos (sin distinguir mayúsculas). Los dos primeros son obligatorios. */
const REQUIRED = ["claude", "anthropic"];
/** Familias de modelos: se buscan como palabra completa para evitar falsos positivos. */
const MODEL_WORDS = ["sonnet", "haiku", "opus", "mythos"];

const TEXT_EXT = new Set([".html", ".js", ".mjs", ".cjs", ".css", ".json", ".svg", ".txt", ".xml", ".webmanifest", ".map", ".md"]);

const patterns = [
  ...REQUIRED.map((w) => ({ word: w, re: new RegExp(w, "gi") })),
  ...MODEL_WORDS.map((w) => ({ word: w, re: new RegExp(`\\b${w}\\b`, "gi") })),
];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else yield p;
  }
}

async function main() {
  try {
    if (!(await stat(root)).isDirectory()) throw new Error();
  } catch {
    console.error(`[check:brand] No existe la carpeta ${root}. Ejecuta antes "vite build".`);
    process.exit(1);
  }

  const findings = [];
  let files = 0;
  for await (const file of walk(root)) {
    files++;
    const rel = relative(root, file);
    for (const { word, re } of patterns) {
      re.lastIndex = 0;
      if (re.test(rel)) findings.push({ file: rel, word, snippet: "(nombre de archivo)" });
    }
    if (!TEXT_EXT.has(extname(file).toLowerCase())) continue;
    const text = await readFile(file, "utf8");
    for (const { word, re } of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const start = Math.max(0, m.index - 40);
        const snippet = text.slice(start, m.index + m[0].length + 40).replace(/\s+/g, " ");
        findings.push({ file: rel, word, snippet });
        if (findings.length > 50) break;
      }
    }
  }

  if (findings.length) {
    console.error(`\n[check:brand] ✖ Se han encontrado ${findings.length} referencias prohibidas en ${relative(process.cwd(), root) || "."}:\n`);
    for (const f of findings) console.error(`  • ${f.file}  «${f.word}»  …${f.snippet}…`);
    console.error("\nEl frontend no puede mencionar al proveedor de IA ni sus modelos. Revisa los imports del cliente.\n");
    process.exit(1);
  }
  console.log(`[check:brand] ✓ ${files} archivos revisados en ${relative(process.cwd(), root) || "."}: sin referencias al proveedor.`);
}

main().catch((err) => {
  console.error("[check:brand] Error inesperado:", err?.message ?? err);
  process.exit(1);
});
