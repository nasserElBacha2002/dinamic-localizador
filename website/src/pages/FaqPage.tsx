import { useEffect, type ReactNode } from "react";
import { MarketingHeader } from "../components/MarketingHeader";
import { MarketingFooter } from "../components/MarketingFooter";
import { LANDING_FAQ, LANDING_INTERNAL_LINKS, type LandingFaqItem } from "../content/landing-editorial";
import shared from "../styles/landing-shared.module.css";
import classes from "../sections/sections.module.css";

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
      <main>
        <section
          id={LANDING_FAQ.sectionId}
          className={`${shared.section} ${classes.faqSection}`}
          aria-labelledby="faq-title"
        >
          <div className={shared.sectionInner}>
            <h1 id="faq-title" className={shared.title}>
              {LANDING_FAQ.sectionTitle}
            </h1>
            <div className={classes.faqList}>
              {LANDING_FAQ.items.map((item) => (
                <details key={item.id} className={classes.faqItem} data-faq-id={item.id}>
                  <summary className={classes.faqQuestion}>
                    <span>{item.question}</span>
                  </summary>
                  <div className={classes.faqAnswer}>
                    <p>
                      <LandingFaqAnswer item={item} />
                    </p>
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <MarketingFooter marketingRoot="/" demoHref={LANDING_INTERNAL_LINKS.solicitarDemo} />
    </div>
  );
}
