import { useEffect } from "react";
import { MarketingFooter } from "../components/MarketingFooter";
import { MarketingHeader } from "../components/MarketingHeader";
import { useLandingDocumentMeta } from "../hooks/useLandingDocumentMeta";
import { CommercialSection } from "../sections/CommercialSection";
import { DemoSection } from "../sections/DemoSection";
import { HeroSection } from "../sections/HeroSection";
import { HomeFaqSection } from "../sections/HomeFaqSection";
import { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { SituationsCarousel } from "../sections/SituationsCarousel";
import { VideoSection } from "../sections/VideoSection";
import { WhatsAppSection } from "../sections/WhatsAppSection";
import { LANDING_OG_IMAGE } from "../content/landing-editorial";

export function LandingPage() {
  const catalogQuery = usePublicCommercialCatalog();
  const trialLimits = catalogQuery.data?.plans.find((plan) => plan.offerKind === "TRIAL")?.trialLimits;

  useLandingDocumentMeta({
    ogImage: LANDING_OG_IMAGE.url,
    ogImageAlt: LANDING_OG_IMAGE.alt,
  });

  useEffect(() => {
    document.getElementById("home-seo-prerender")?.remove();
    const anchor = window.location.hash.slice(1);
    if (anchor) {
      document.getElementById(anchor)?.scrollIntoView?.();
    }
  }, []);

  return (
    <div className="marketing-root">
      <MarketingHeader />
      <main>
        <HeroSection />
        <VideoSection />
        <WhatsAppSection />
        <CommercialSection catalogQuery={catalogQuery} />
        <SituationsCarousel />
        <HomeFaqSection trialLimits={trialLimits} />
        <DemoSection />
      </main>
      <MarketingFooter />
    </div>
  );
}
