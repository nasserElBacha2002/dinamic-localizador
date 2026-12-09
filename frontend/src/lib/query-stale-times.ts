/**
 * DIN-595: `staleTime` por recurso (no hay un valor global; el default de React Query sigue en 0).
 *
 * Mientras una query está fresca, volver a una vista o al foco de la pestaña no la vuelve a pedir.
 * Las mutaciones siguen invalidando sus keys, así que las listas y formularios se refrescan igual
 * después de crear o editar. Al cerrar sesión o cambiar de empresa se limpia toda la caché.
 *
 * No aplica a `useCompanySettingsForOperationCreate` (staleTime 0 a propósito).
 */
const MINUTE_MS = 60_000;

export const QUERY_STALE_TIMES = {
  /** Catálogos chicos de la empresa: categorías de colaborador, clientes para selects, tipos de ausencia. */
  catalog: 10 * MINUTE_MS,
  /** Zonas de la empresa (catálogo grande, se invalida al crear/editar/geocodificar zona). */
  locationZones: 10 * MINUTE_MS,
  /** `/companies/:id/me` (membresía y permisos del usuario en la empresa activa). */
  companyMembership: 2 * MINUTE_MS,
  /** `/companies/:id/commercial-workspace` (plan y restricciones de la prueba). */
  commercialWorkspace: 2 * MINUTE_MS,
  /** `absence-requests/storage-health` (chequeo de acceso a GCS en el backend). */
  storageHealth: 5 * MINUTE_MS,
  /** Catálogo comercial de facturación (plataforma). */
  commercialCatalog: 5 * MINUTE_MS,
} as const;
