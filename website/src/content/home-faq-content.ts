import type { PublicCommercialTrialLimits } from "../types/public-commercial-catalog";

export const SECURITY_PRIVATE_PATH = "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/";

export const HOME_FAQ = {
  id: "preguntas-frecuentes-home",
  title: "Preguntas frecuentes",
  trialQuestion: "¿Qué incluye la prueba?",
  securityQuestion: "¿Sirve para empresas de seguridad privada?",
  securityAnswer:
    "Sí. Dinamic Operations se usa para coordinar puestos y relevos en empresas de seguridad privada: programación de puestos, asignación, registro de llegada y revisión de cobertura.",
  securityLinkLabel: "Ver el caso de uso de seguridad privada",
  setupQuestion: "¿Cuánto lleva ponerlo en marcha?",
  setupAnswer: "En menos de una semana está todo activo",
} as const;

export function homeTrialFacts(limits?: PublicCommercialTrialLimits | null): string[] {
  const {
    seatMax = 10,
    locationMax = 3,
    whatsappDailyTurns = 15,
    whatsappWeeklyTurns = 45,
    whatsappDailyOutbounds = 25,
    whatsappWeeklyOutbounds = 75,
  } = limits ?? {};

  return [
    `Hasta ${seatMax} colaboradores`,
    `Hasta ${locationMax} ubicaciones operativas`,
    `WhatsApp: ${whatsappDailyTurns} turnos por día y ${whatsappWeeklyTurns} por semana`,
    `WhatsApp saliente: ${whatsappDailyOutbounds} por día y ${whatsappWeeklyOutbounds} por semana`,
  ];
}
