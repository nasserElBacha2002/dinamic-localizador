/** Un envío medible es un 2xx real. El honeypot responde 200 con delivered en false. */
export function isMeasurableDemoSuccess(delivered: boolean, companyWebsite: string): boolean {
  return delivered && companyWebsite === "";
}
