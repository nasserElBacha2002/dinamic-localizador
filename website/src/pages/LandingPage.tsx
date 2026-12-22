import { useEffect } from "react";
import { MarketingFooter } from "../components/MarketingFooter";
import { MarketingHeader } from "../components/MarketingHeader";
import { useLandingDocumentMeta } from "../hooks/useLandingDocumentMeta";
import { CommercialSection } from "../sections/CommercialSection";
import { DemoSection } from "../sections/DemoSection";
import { HeroSection } from "../sections/HeroSection";
import { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { usePublicLaunchPromotion } from "../hooks/usePublicLaunchPromotion";
import { PromotionBar } from "../sections/PromotionBar";
import { SituationsCarousel } from "../sections/SituationsCarousel";
import { VideoSection } from "../sections/VideoSection";
import { WhatsAppSection } from "../sections/WhatsAppSection";
import { LANDING_OG_IMAGE } from "../content/landing-editorial";

export function LandingPage() {
  const catalogQuery = usePublicCommercialCatalog();

  const launchPromotion = usePublicLaunchPromotion();
  const offer = launchPromotion.ready ? launchPromotion.data?.promotion : null;
  const promotion = offer && catalogQuery.data?.plans.some(
    (plan) => plan.planId === offer.billingPlanId && plan.planKind === "STANDARD" && plan.offerKind !== "TRIAL",
  ) ? offer : null;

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
      {promotion ? <PromotionBar promotion={promotion} /> : null}
      <main>
        <HeroSection />
        <VideoSection />
        <WhatsAppSection />
        <CommercialSection catalogQuery={catalogQuery} promotion={promotion} />
        <SituationsCarousel />
        <DemoSection />
      </main>
      <MarketingFooter />
    </div>
  );
}
