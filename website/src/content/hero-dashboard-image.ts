/** Captura fija del tablero de Inicio (hero móvil, DIN-749). Origen: SS-01 recortado, no publicar el PNG fuente. */
export const HERO_MOBILE_DASHBOARD_IMAGE = {
  alt: "Tablero de Inicio de Dinamic Operations con resumen operativo del día en una empresa demo",
  width: 780,
  height: 434,
  basePath: "/marketing/home/hero-dashboard-mobile",
} as const;

export function heroMobileDashboardWebpSrcSet(): string {
  const { basePath } = HERO_MOBILE_DASHBOARD_IMAGE;
  return `${basePath}-390.webp 390w, ${basePath}-780.webp 780w, ${basePath}-1170.webp 1170w`;
}
