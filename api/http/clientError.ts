import Anthropic from "@anthropic-ai/sdk";
import { MESSAGES } from "../messages";

/** Traduce cualquier error interno a un mensaje propio. Nunca se reenvía el original. */
export function clientMessageFor(err: unknown, fallback: string = MESSAGES.designFailed): string {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return MESSAGES.timeout;
  if (err instanceof Anthropic.RateLimitError) return MESSAGES.busy;
  if (err instanceof Anthropic.InternalServerError) return MESSAGES.busy;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) {
    return MESSAGES.unavailable;
  }
  if (err instanceof Anthropic.APIConnectionError) return MESSAGES.busy;
  return fallback;
}
