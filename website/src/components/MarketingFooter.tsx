import { DEMO_CTA_LABEL } from "../content/landing-content";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { getOperationsLoginUrl } from "../config/operations-app-url";
import { EDITORIAL_INDEX_PATH } from "../content/editorial/index-path";
import { LANDING_FAQ, LANDING_INTERNAL_LINKS } from "../content/landing-editorial";
import { PRIVACY_POLICY_SEO } from "../content/privacy-policy-content";
import classes from "../sections/sections.module.css";
import { LinkedInFollowLink } from "./LinkedInFollowLink";
import { WhatsAppContactLink } from "./WhatsAppContactLink";

type MarketingFooterProps = {
  marketingRoot?: string;
  demoHref?: string;
};

export function MarketingFooter({ marketingRoot = "", demoHref = "#solicitar-demo" }: MarketingFooterProps) {
  const loginUrl = getOperationsLoginUrl();
  const section = (hash: string) => `${marketingRoot}${hash}`;

  return (
    <footer className={classes.footer}>
      <div className={classes.footerInner}>
        <div className={classes.footerBrand}>
          <span>© {new Date().getFullYear()} Dinamic Operations</span>
          <LinkedInFollowLink className={classes.footerLinkedIn} />
        </div>
        <nav className={classes.footerNav} aria-label="Enlaces del sitio">
          <a href={section("#como-funciona")}>Cómo funciona</a>
          <a href={section("#situaciones")}>Situaciones</a>
          <a href={loginUrl}>Ingresar</a>
          <a
            href={demoHref}
            onClick={() => trackMarketingEvent("cta_demo_click", { location: "footer" })}
          >
            {DEMO_CTA_LABEL}
          </a>
          <WhatsAppContactLink location="footer" />
          <a href={EDITORIAL_INDEX_PATH}>Recursos</a>
          <a href="/blog/">Blog de gestión operativa</a>
          <a href={LANDING_INTERNAL_LINKS.faq}>{LANDING_FAQ.sectionTitle}</a>
          <a href={PRIVACY_POLICY_SEO.pathname}>Política de privacidad</a>
          <button type="button" data-cookie-preferences>
            Preferencias de cookies
          </button>
        </nav>
      </div>
    </footer>
  );
}
