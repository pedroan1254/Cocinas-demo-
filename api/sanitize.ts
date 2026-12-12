/**
 * Filtro de salida para todo texto generado que llega al cliente.
 * Elimina frases que mencionen proveedores, modelos o tecnología interna.
 */
const FORBIDDEN = /\b(claude|anthropic|sonnet|opus|haiku|fable|mythos|openai|chatgpt|gpt-?\d*|gemini|llama|mistral|llm|modelo de lenguaje|language model|system prompt|prompt del sistema|api key)\b/i;

export function sanitizeText(text: string, maxLength = 1200): string {
  const clean = text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
  const sentences = clean.split(/(?<=[.!?¡¿])\s+/);
  const kept = sentences.filter((s) => !FORBIDDEN.test(s));
  return kept.join(" ").slice(0, maxLength).trim();
}

export function sanitizeList(items: string[], max = 8, maxLength = 300): string[] {
  return items
    .map((t) => sanitizeText(t, maxLength))
    .filter(Boolean)
    .slice(0, max);
}

/** Recorta a `max` caracteres cortando en el último espacio y añadiendo «…» (máx. max + 1 caracteres). */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const NOTES_SUMMARY_MAX = 600;
export const NOTES_WARNING_MAX = 200;
export const NOTES_WARNINGS_COUNT = 6;

/** Notas del diseño que llegan al cliente (diseño, ajustes y variantes): una sola vía de saneado y límites. */
export function sanitizeNotes(notes: { summary: string; warnings: string[] }, fallbackSummary: string) {
  return {
    summary: clipText(sanitizeText(notes.summary, 5000), NOTES_SUMMARY_MAX) || fallbackSummary,
    warnings: sanitizeList(notes.warnings, NOTES_WARNINGS_COUNT, 5000).map((w) => clipText(w, NOTES_WARNING_MAX)),
  };
}

export function containsForbidden(text: string): boolean {
  return FORBIDDEN.test(text);
}
