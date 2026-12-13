/** Longitud mínima que exige el servidor (el servidor decide siempre; esto solo avisa antes). */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

/** Requisitos que se muestran al elegir una contraseña nueva. */
export const PASSWORD_REQUIREMENTS = [`Al menos ${MIN_PASSWORD_LENGTH} caracteres.`, "Distinta de la contraseña actual."] as const;

export interface PasswordCheck {
  /** Cumple cada requisito, en el mismo orden que `PASSWORD_REQUIREMENTS`. */
  met: [boolean, boolean];
  /** Primer problema en español, o null si se puede enviar. */
  problem: string | null;
}

export function checkNewPassword(current: string, next: string, repeat: string): PasswordCheck {
  const longEnough = next.length >= MIN_PASSWORD_LENGTH;
  const different = next.length > 0 && next !== current;
  let problem: string | null = null;
  if (!current) problem = "Escribe tu contraseña actual.";
  else if (!longEnough) problem = `La contraseña nueva debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  else if (next.length > MAX_PASSWORD_LENGTH) problem = "La contraseña nueva es demasiado larga.";
  else if (!different) problem = "La contraseña nueva debe ser distinta de la actual.";
  else if (repeat !== next) problem = "Las dos contraseñas nuevas no coinciden.";
  return { met: [longEnough, different], problem };
}
