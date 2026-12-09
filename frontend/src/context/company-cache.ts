import type { CompanyMembershipSummary } from "../types/company";

/**
 * DIN-595: decide si hay que vaciar la caché de React Query cuando cambia la membresía activa.
 * Se vacía si cambia la empresa o si cambia el rol del usuario en la misma empresa: los datos
 * cacheados dependen de los permisos del rol y no deben mostrarse con otro contexto de autorización.
 */
export function shouldClearQueryCacheOnMembershipChange(
  previous: Pick<CompanyMembershipSummary, "companyId" | "role"> | null,
  next: Pick<CompanyMembershipSummary, "companyId" | "role"> | null,
): boolean {
  if (!previous) {
    return false;
  }
  if (!next) {
    return true;
  }
  return previous.companyId !== next.companyId || previous.role !== next.role;
}
