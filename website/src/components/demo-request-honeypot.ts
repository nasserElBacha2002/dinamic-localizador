/** Ignora autofill del navegador en el honeypot; solo envía valor si hubo edición manual confiable. */
export function marketingDemoHoneypotValue(
  raw: string | undefined,
  touchedByUser: boolean,
): string {
  if (!touchedByUser) {
    return "";
  }
  return raw?.trim() ?? "";
}

export function shouldMarkHoneypotTouchedByInput(isTrusted: boolean): boolean {
  return isTrusted;
}