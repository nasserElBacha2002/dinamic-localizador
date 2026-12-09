export type DemoRequestMeasurementPayload = {
  delivered: boolean;
  outcome?: string;
};

/** Un solo demo_request por envío aceptado; el backend marca spam con outcome explícito. */
export function isMeasurableDemoSuccess(result: DemoRequestMeasurementPayload): boolean {
  if (result.outcome === "spam_rejected") {
    return false;
  }
  if (result.outcome === "delivered") {
    return true;
  }
  return result.delivered === true;
}