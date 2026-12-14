import { useEffect, type ReactNode } from "react";
import { MarketingHeader } from "../components/MarketingHeader";
import { MarketingFooter } from "../components/MarketingFooter";
import { FAQ_PRIMARY_CTA_LABEL, LANDING_FAQ, LANDING_INTERNAL_LINKS, type LandingFaqItem } from "../content/landing-editorial";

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
  useEffect(() => {
    document.getElementById("faq-seo-prerender")?.remove();
  }, []);

  return (
    <div className="marketing-root">
      <MarketingHeader marketingRoot="/" demoHref={LANDING_INTERNAL_LINKS.solicitarDemo} />
      <main className="faq-page">
        <section id={LANDING_FAQ.sectionId} aria-labelledby="faq-title">
          <h1 id="faq-title">{LANDING_FAQ.sectionTitle}</h1>
          {LANDING_FAQ.items.map((item) => (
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
