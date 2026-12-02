export type CommercialOperationalPolicy = {
  loaded: boolean;
  expiredReadOnly: boolean;
  blockNewEmployees: boolean;
  blockNewOperations: boolean;
  blockNewLocations: boolean;
  blockNewAttendance: boolean;
  blockImports: boolean;
  allowQueries: true;
  allowExports: true;
  allowExistingAttendanceCheckout: true;
  reason: string;
};

const REASON =
  "La prueba venció. Podés consultar, exportar y cerrar asistencias ya iniciadas. Las altas nuevas quedan deshabilitadas.";

export function deriveCommercialOperationalPolicy(
  operationalRestriction: string | null | undefined,
  loaded: boolean,
): CommercialOperationalPolicy {
  const expiredReadOnly = loaded && operationalRestriction === "TRIAL_EXPIRED_READ_ONLY";
  return {
    loaded,
    expiredReadOnly,
    blockNewEmployees: expiredReadOnly,
    blockNewOperations: expiredReadOnly,
    blockNewLocations: expiredReadOnly,
    blockNewAttendance: expiredReadOnly,
    blockImports: expiredReadOnly,
    allowQueries: true,
    allowExports: true,
    allowExistingAttendanceCheckout: true,
    reason: REASON,
  };
}
