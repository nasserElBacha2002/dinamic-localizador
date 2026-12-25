import { startCookieConsent } from "./cookie-consent-controller";

startCookieConsent();

const securityDemoRoot = document.getElementById("security-demo-form-root");
if (securityDemoRoot) {
  void import("../components/mount-security-demo").then(
    ({ mountSecurityDemo }) => mountSecurityDemo(securityDemoRoot),
    () => {
      // El enlace original sigue disponible si el módulo no carga.
    },
  );
}
