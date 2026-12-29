/** Solo tests: enlaces «Solicitá una demo» en main/footer de la home móvil. */
export function listLandingMobileDemoNavLinks(container: ParentNode): Element[] {
  return Array.from(
    container.querySelectorAll('main a[href="#solicitar-demo"], footer a[href="#solicitar-demo"]'),
  ).filter((link) => link.textContent?.trim() === "Solicitá una demo");
}

function headerMobileDemoNavVisible(container: ParentNode): boolean {
  const header = container.querySelector("header");
  if (!header) {
    return false;
  }
  return Array.from(header.querySelectorAll('a[href="#solicitar-demo"]')).some((link) => {
    if (link.textContent?.trim() !== "Solicitá una demo") {
      return false;
    }
    const nav = link.closest("nav");
    return nav !== null && !nav.hasAttribute("hidden");
  });
}

/** CTAs «Solicitá una demo» visibles: main/footer + header móvil solo con menú abierto. */
export function countVisibleLandingDemoNavLinks(container: ParentNode): number {
  return listLandingMobileDemoNavLinks(container).length + (headerMobileDemoNavVisible(container) ? 1 : 0);
}