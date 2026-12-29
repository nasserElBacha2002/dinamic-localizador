import { useLayoutEffect, type ReactNode } from "react";
import { MarketingHeader } from "../components/MarketingHeader";
import { MarketingFooter } from "../components/MarketingFooter";
import {
  FAQ_PRIMARY_CTA_LABEL,
  FAQ_SCHEMA_ID,
  LANDING_FAQ,
  LANDING_FAQ_IDS,
  LANDING_INTERNAL_LINKS,
  buildFaqJsonLd,
  type LandingFaqItem,
} from "../content/landing-editorial";

import {
  standardTrialVsLaunchPromotionFaqAnswer,
  tryBeforeContractingFaqAnswer,
} from "../content/commercial-offers-copy";
import { FAQ_TRIAL_LIMITS, trialIncludeLines } from "../content/trial-includes";
import { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";

function LandingFaqAnswer({ item }: { item: LandingFaqItem }) {
  if (typeof item.answer === "string") {
    return <>{item.answer}</>;
  }
  const nodes: ReactNode[] = item.answer.map((segment, index) => {
    if (segment.type === "text") {
      return segment.value;
    }
    return (
      <a key={`${item.id}-link-${index}`} href={segment.href}>
        {segment.label}
      </a>
    );
  });
  return <>{nodes}</>;
}

export function FaqPage() {
  const { data } = usePublicCommercialCatalog();
  const limits = data?.plans.find((plan) => plan.offerKind === "TRIAL")?.trialLimits;

  useLayoutEffect(() => {
    document.getElementById("faq-seo-prerender")?.remove();
  }, []);

  const trialDays = limits?.durationDays ?? FAQ_TRIAL_LIMITS.durationDays;
  const items = LANDING_FAQ.items.map((item) => {
    if (limits && item.id === LANDING_FAQ_IDS.trialIncludes) {
      return { ...item, answer: trialIncludeLines(limits).join(". ") + "." };
    }
    if (item.id === LANDING_FAQ_IDS.tryBeforeContracting) {
      return { ...item, answer: tryBeforeContractingFaqAnswer(trialDays) };
    }
    if (item.id === LANDING_FAQ_IDS.launchVsStandardTrial) {
      return { ...item, answer: standardTrialVsLaunchPromotionFaqAnswer(trialDays) };
    }
    return item;
  });

  useLayoutEffect(() => {
    const schema = document.getElementById(FAQ_SCHEMA_ID);
    if (schema) schema.textContent = buildFaqJsonLd(items);
  }, [items]);

  return (
    <div className="marketing-root">
      <MarketingHeader marketingRoot="/" demoHref={LANDING_INTERNAL_LINKS.solicitarDemo} />
      <main className="faq-page">
        <section id={LANDING_FAQ.sectionId} aria-labelledby="faq-title">
          <h1 id="faq-title">{LANDING_FAQ.sectionTitle}</h1>
          {items.map((item) => (
            <details key={item.id} data-faq-id={item.id}>
              <summary>{item.question}</summary>
              <div className="faq-answer">
                <p><LandingFaqAnswer item={item} /></p>
              </div>
            </details>
          ))}
          <a className="faq-primary-cta" href={LANDING_INTERNAL_LINKS.solicitarDemo}>
            {FAQ_PRIMARY_CTA_LABEL}
          </a>
        </section>
      </main>
      <MarketingFooter marketingRoot="/" demoHref={LANDING_INTERNAL_LINKS.solicitarDemo} />
    </div>
  );
}
