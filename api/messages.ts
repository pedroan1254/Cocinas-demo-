/** Catálogo de mensajes que ve el cliente. Nunca se reenvían errores originales. */
export const MESSAGES = {
  designFailed: "No hemos podido generar el diseño, inténtalo de nuevo.",
  timeout: "Nova está tardando más de lo normal. Inténtalo de nuevo en unos minutos.",
  busy: "Ahora mismo hay muchas peticiones. Espera un momento y vuelve a intentarlo.",
  unavailable: "El diseño automático no está disponible en este momento. Inténtalo más tarde.",
  invalidInput: "Revisa los datos marcados: hay valores fuera de rango.",
  quotaSession: "Has alcanzado el máximo de diseños de hoy. Vuelve mañana o pide presupuesto y te ayudamos personalmente.",
  quotaIp: "Se ha alcanzado el máximo de diseños de hoy desde esta conexión. Inténtalo mañana.",
  burst: "Vas muy rápido. Espera un minuto antes de pedir otro diseño.",
  forbiddenOrigin: "Origen no permitido.",
  notFound: "No encontrado.",
  generic: "Ha ocurrido un error inesperado. Inténtalo de nuevo.",
  tooLarge: "La petición es demasiado grande.",
} as const;
