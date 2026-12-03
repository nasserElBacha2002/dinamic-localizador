const MAX_PATH_LENGTH = 180;
const RESOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_ID = /^\d{2,}$/;

function isResourceSegment(segment: string): boolean {
  return RESOURCE_ID.test(segment) || NUMERIC_ID.test(segment);
}

export function safeMeasurementPath(pathname: unknown): string {
  if (
    typeof pathname !== "string" ||
    !pathname.startsWith("/") ||
    pathname.includes("@") ||
    pathname.includes("?") ||
    pathname.includes("#") ||
    pathname.includes("=") ||
    pathname.includes("&") ||
    pathname.length > MAX_PATH_LENGTH
  ) {
    return "/";
  }
  const kept = pathname.split("/").filter((segment) => segment.length > 0 && !isResourceSegment(segment));
  const path = `/${kept.join("/")}`;
  if (path.length > MAX_PATH_LENGTH) {
    return "/";
  }
  return path;
}

export function buildMeasurementPage(input: {
  pathname?: string | null;
  origin?: string | null;
  referrer?: string | null;
}): { page_path: string; page_location: string; page_referrer: string } {
  const page_path = safeMeasurementPath(input.pathname);
  const origin =
    typeof input.origin === "string" && input.origin.length > 0 && !input.origin.includes("@") ? input.origin : "";
  const page_location = origin ? `${origin}${page_path}` : "";
  let page_referrer = "";
  if (input.referrer) {
    try {
      const url = new URL(input.referrer);
      if (!url.origin.includes("@")) {
        page_referrer = `${url.origin}${safeMeasurementPath(url.pathname)}`;
      }
    } catch {
      page_referrer = "";
    }
  }
  return { page_path, page_location, page_referrer };
}

export function measurementPage(): { page_path: string; page_location: string; page_referrer: string } {
  return buildMeasurementPage({
    pathname: window.location?.pathname,
    origin: window.location?.origin,
    referrer: window.document?.referrer,
  });
}
