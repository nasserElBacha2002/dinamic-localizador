import { useEffect, useRef } from "react";
import { MarketingFooter } from "../components/MarketingFooter";
import { MarketingHeader } from "../components/MarketingHeader";
import { useLandingDocumentMeta } from "../hooks/useLandingDocumentMeta";
import { CommercialSection } from "../sections/CommercialSection";
import { DemoSection } from "../sections/DemoSection";
import { HeroSection } from "../sections/HeroSection";
import { PromotionBar } from "../sections/PromotionBar";
import { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { usePublicLaunchPromotion } from "../hooks/usePublicLaunchPromotion";
import { SituationsCarousel } from "../sections/SituationsCarousel";
import { VideoSection } from "../sections/VideoSection";
import { WhatsAppSection } from "../sections/WhatsAppSection";
import { LANDING_OG_IMAGE } from "../content/landing-editorial";
import { landingMobileSuppressesVideoDemoCta } from "./landing-mobile-demo-cta";

export function LandingPage() {
  const catalogQuery = usePublicCommercialCatalog();
  const suppressMobileVideoDemoCta = landingMobileSuppressesVideoDemoCta(catalogQuery);

  const launchPromotion = usePublicLaunchPromotion();
  const offer = launchPromotion.ready ? launchPromotion.data?.promotion : null;
  const promotedPlan = offer && catalogQuery.data?.plans.find(
    (plan) => plan.planId.toLowerCase() === offer.billingPlanId.toLowerCase() && plan.planKind === "STANDARD" && plan.offerKind !== "TRIAL",
  );
  const promotion = promotedPlan ? offer : null;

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

  const planesScrollDone = useRef(false);
  const planesUserScrolled = useRef(false);

  useEffect(() => {
    if (window.location.hash.slice(1) !== "planes") {
      return;
    }
    const markUserScroll = () => {
      planesUserScrolled.current = true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
        markUserScroll();
      }
    };
    window.addEventListener("wheel", markUserScroll, { passive: true });
    window.addEventListener("touchmove", markUserScroll, { passive: true });
    window.addEventListener("pointerdown", markUserScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("wheel", markUserScroll);
      window.removeEventListener("touchmove", markUserScroll);
      window.removeEventListener("pointerdown", markUserScroll);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (anchor !== "planes" || catalogQuery.isLoading || launchPromotion.isLoading || planesScrollDone.current) {
      return;
    }
    planesScrollDone.current = true;
    if (!planesUserScrolled.current) {
      document.getElementById("planes")?.scrollIntoView?.();
    }
  }, [catalogQuery.isLoading, launchPromotion.isLoading]);

  return (
    <div className="marketing-root">
      <MarketingHeader />
      {promotion && promotedPlan ? <PromotionBar promotion={promotion} planName={promotedPlan.displayName} /> : null}
      <main>
        <HeroSection catalogQuery={catalogQuery} />
        <VideoSection hideDemoCtaOnMobile={suppressMobileVideoDemoCta} />
        <WhatsAppSection />
        <CommercialSection catalogQuery={catalogQuery} promotion={promotion} />
        <SituationsCarousel hideDemoCtaOnMobile />
        <DemoSection />
      </main>
      <MarketingFooter />
    </div>
  );
}
