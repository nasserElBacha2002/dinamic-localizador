export const DEMO_INDUSTRIES = {
  limpieza: "Limpieza",
  seguridad_privada: "Seguridad privada",
} as const;

export type DemoIndustry = keyof typeof DEMO_INDUSTRIES;

export type DemoRequestValues = {
  fullName: string;
  company: string;
  email: string;
  employeeRange: string;
  phone?: string;
  serviceLocations?: string;
  selectedPlanId?: string;
  industry?: DemoIndustry;
  attribution?: Record<string, string>;
};
