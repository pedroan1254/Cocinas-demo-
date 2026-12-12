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

export function containsForbidden(text: string): boolean {
  return FORBIDDEN.test(text);
}
