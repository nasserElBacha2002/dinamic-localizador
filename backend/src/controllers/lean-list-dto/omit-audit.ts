export const AUDIT_FIELD_NAMES = ["createdAt", "updatedAt", "createdBy", "updatedBy"] as const;

export type AuditFieldName = (typeof AUDIT_FIELD_NAMES)[number];

type PreserveOptions<T extends object, P extends readonly AuditFieldName[]> = {
  preserve?: P;
};

export type OmitAuditResult<
  T extends object,
  P extends readonly AuditFieldName[],
> = Omit<T, Exclude<AuditFieldName, P[number]>>;

/**
 * Shallow copy that drops top-level audit keys present on `source`.
 * Does not mutate `source` and does not walk nested objects.
 * Use `preserve` to keep specific audit fields on this response.
 */
export function omitAudit<
  T extends object,
  const P extends readonly AuditFieldName[] = [],
>(
  source: T,
  options?: PreserveOptions<T, P>,
): OmitAuditResult<T, P> {
  const preserve = new Set<AuditFieldName>(options?.preserve ?? []);
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const auditKey = key as AuditFieldName;
    if (AUDIT_FIELD_NAMES.includes(auditKey) && !preserve.has(auditKey)) {
      continue;
    }
    result[key] = value;
  }

  return result as OmitAuditResult<T, P>;
}