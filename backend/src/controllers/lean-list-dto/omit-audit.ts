export const AUDIT_FIELD_NAMES = ["createdAt", "updatedAt", "createdBy", "updatedBy"] as const;

export type AuditFieldName = (typeof AUDIT_FIELD_NAMES)[number];

export type OmitAuditOptions = {
  readonly preserve?: readonly AuditFieldName[];
};

export function omitAudit<T extends object>(source: T): Omit<T, AuditFieldName>;
export function omitAudit<
  T extends object,
  const P extends readonly AuditFieldName[],
>(source: T, options: { preserve: P }): Omit<T, Exclude<AuditFieldName, P[number]>>;
export function omitAudit<T extends object>(
  source: T,
  options?: OmitAuditOptions,
): Omit<T, AuditFieldName> {
  const preserve = new Set<AuditFieldName>(options?.preserve ?? []);
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const auditKey = key as AuditFieldName;
    if (AUDIT_FIELD_NAMES.includes(auditKey) && !preserve.has(auditKey)) {
      continue;
    }
    result[key] = value;
  }

  return result as Omit<T, AuditFieldName>;
}