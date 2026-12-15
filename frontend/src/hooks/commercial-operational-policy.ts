export type CommercialOperationalPolicy = {
  loaded: boolean;
  expiredReadOnly: boolean;
  financialPaymentSuspended: boolean;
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

const TRIAL_EXPIRED_REASON =
  "La prueba venció. Podés consultar, exportar y cerrar asistencias ya iniciadas. Las altas nuevas quedan deshabilitadas.";

const FINANCIAL_SUSPENSION_REASON =
  "El servicio está suspendido por mora en el pago. Podés consultar, exportar y cerrar asistencias iniciadas antes de la suspensión.";

export function deriveCommercialOperationalPolicy(
  operationalRestriction: string | null | undefined,
  loaded: boolean,
): CommercialOperationalPolicy {
  const expiredReadOnly = loaded && operationalRestriction === "TRIAL_EXPIRED_READ_ONLY";
  const financialPaymentSuspended =
    loaded && operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED";
  const readOnlyLike = expiredReadOnly || financialPaymentSuspended;
  return {
    loaded,
    expiredReadOnly,
    financialPaymentSuspended,
    blockNewEmployees: readOnlyLike,
    blockNewOperations: readOnlyLike,
    blockNewLocations: readOnlyLike,
    blockNewAttendance: readOnlyLike,
    blockImports: readOnlyLike,
    allowQueries: true,
    allowExports: true,
    allowExistingAttendanceCheckout: true,
    reason: financialPaymentSuspended ? FINANCIAL_SUSPENSION_REASON : TRIAL_EXPIRED_REASON,
  };
}