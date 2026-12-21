import { env } from "../config/env";

export function buildOperationsRegistrationUrl(input?: {
  searchParams?: URLSearchParams;
}): string {
  const base = env.FRONTEND_URL.replace(/\/+$/, "");
  const path = "/registro/promocion";
  const query = input?.searchParams?.toString();
  return query ? `${base}${path}?${query}` : `${base}${path}`;
}