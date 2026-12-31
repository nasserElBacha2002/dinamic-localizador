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

const editorialLaunchOfferRoot = document.getElementById("editorial-launch-offer-root");
if (editorialLaunchOfferRoot) {
  void import("../components/mount-editorial-launch-offer").then(
    ({ mountEditorialLaunchOffer }) => mountEditorialLaunchOffer(editorialLaunchOfferRoot),
    () => {
      // Si el módulo no carga, el hero editorial sigue disponible sin el bloque promo.
    },
  );
}
