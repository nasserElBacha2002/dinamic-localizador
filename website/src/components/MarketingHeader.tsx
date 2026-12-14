import { useEffect, useId, useRef, useState } from "react";
import { DEMO_CTA_LABEL } from "../content/landing-content";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { getOperationsLoginUrl } from "../config/operations-app-url";
import { BrandLogo } from "./BrandLogo";
import classes from "./marketing-header.module.css";
import shared from "../styles/landing-shared.module.css";

type MarketingHeaderProps = {
  /** Prefijo para anclas de secciones (p. ej. "/" en landings secundarias). */
  marketingRoot?: string;
  demoHref?: string;
};

export function MarketingHeader({ marketingRoot = "", demoHref = "#solicitar-demo" }: MarketingHeaderProps) {
  const loginUrl = getOperationsLoginUrl();
  const section = (hash: string) => `${marketingRoot}${hash}`;

  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !mobileMenuRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const closeMobileMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element) || !event.target.closest("a")) return;
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  };
  const sectionLinks = () => (
    <>
      <a href={section("#como-funciona")}>Cómo funciona</a>
      <a href={section("#control")}>Control</a>
      <a href={section("#situaciones")}>Situaciones</a>
    </>
  );
  const demoLink = () => (
    <a
      className={shared.btnPrimary}
      href={demoHref}
      onClick={() => trackMarketingEvent("cta_demo_click", { location: "header" })}
    >
      {DEMO_CTA_LABEL}
    </a>
  );

  return (
    <header className={classes.header}>
      <div className={classes.inner}>
        <a href="/" className={classes.logoLink} aria-label="Inicio Dinamic Operations">
          <BrandLogo variant="horizontal" className={classes.logoDesktop} />
          <BrandLogo variant="isotype" className={classes.logoMobile} />
        </a>
        <nav className={classes.nav} aria-label="Secciones">
          {sectionLinks()}
        </nav>
        <div className={classes.actions}>
          <a className={classes.loginLink} href={loginUrl}>Ingresar</a>
          {demoLink()}
        </div>
        <div className={classes.mobileMenu} ref={mobileMenuRef}>
          <button
            ref={menuButtonRef}
            type="button"
            className={classes.menuButton}
            aria-label="Menú de navegación"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <nav id={menuId} aria-label="Secciones" className={classes.mobileNav} hidden={!menuOpen} onClick={closeMobileMenu}>
            {sectionLinks()}
            <a href={loginUrl}>Ingresar</a>
            {demoLink()}
          </nav>
        </div>
      </div>
    </header>
  );
}
