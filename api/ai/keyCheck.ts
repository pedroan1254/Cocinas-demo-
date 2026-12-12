import Anthropic from "@anthropic-ai/sdk";

/** Comprueba una clave con la llamada más barata posible (listar modelos, 1 resultado). */
export type KeyChecker = (apiKey: string) => Promise<boolean>;

export const checkAiKey: KeyChecker = async (apiKey) => {
  try {
    const client = new Anthropic({ apiKey, timeout: 15_000, maxRetries: 0 });
    await client.models.list({ limit: 1 });
    return true;
  } catch {
    return false;
  }
};
