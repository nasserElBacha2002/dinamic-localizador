import { CleaningCompaniesLandingPage } from "./pages/CleaningCompaniesLandingPage";
import { FaqPage } from "./pages/FaqPage";
import { LandingPage } from "./pages/LandingPage";
import { LaunchPromotionLandingPage } from "./pages/LaunchPromotionLandingPage";
import { PrivacyPolicyPage } from "./pages/PrivacyPolicyPage";
import { resolveMarketingRoute } from "./marketing-path";

export function App() {
  const route = resolveMarketingRoute(window.location.pathname);
  if (route === "cleaning") {
    return <CleaningCompaniesLandingPage />;
  }
  if (route === "privacy") {
    return <PrivacyPolicyPage />;
  }
  if (route === "faq") {
    return <FaqPage />;
  }
  if (route === "launchPromotion") {
    return <LaunchPromotionLandingPage />;
  }
  return <LandingPage />;
}
