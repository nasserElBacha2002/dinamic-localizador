import { Navigate, useLocation } from "react-router";
import {
  buildLegacyCommercialRedirectPath,
  buildLegacyInfrastructureRedirectPath,
} from "./platform-billing-redirect-paths";

export function LegacyCommercialCatalogRedirect() {
  const location = useLocation();
  return <Navigate to={buildLegacyCommercialRedirectPath("catalog", location.search)} replace />;
}

export function LegacyCompanyCommercialRedirect() {
  const location = useLocation();
  return <Navigate to={buildLegacyCommercialRedirectPath("subscriptions", location.search)} replace />;
}

export function LegacyInfrastructureRedirect({ fromPath }: { fromPath: string }) {
  const location = useLocation();
  return <Navigate to={buildLegacyInfrastructureRedirectPath(fromPath, location.search)} replace />;
}