const STORAGE_KEY = "dop_initial_campaign";
const CAMPAIGN_KEYS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id",
  "gclid", "gbraid", "wbraid",
] as const;

function campaignParams(source: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of CAMPAIGN_KEYS) {
    const value = source.get(key);
    if (value) params.set(key, value);
  }
  return params;
}

export function captureInitialCampaign(): URLSearchParams {
  const current = campaignParams(new URLSearchParams(window.location.search));
  try {
    const saved = window.sessionStorage.getItem(STORAGE_KEY);
    if (saved !== null) return campaignParams(new URLSearchParams(saved));
    window.sessionStorage.setItem(STORAGE_KEY, current.toString());
  } catch {
    // El banner y el reenvío de la URL actual funcionan sin almacenamiento.
  }
  return current;
}

export function readDemoCampaign(): Record<string, string> | undefined {
  const current = campaignParams(new URLSearchParams(window.location.search));
  const campaign = current.size ? current : captureInitialCampaign();
  // Keep marketing metadata within the bounds accepted by the lead API.
  const attribution: Record<string, string> = {};
  campaign.forEach((value, key) => {
    if (value.length <= 512) attribution[key] = value;
  });
  return Object.keys(attribution).length ? attribution : undefined;
}

export function replayCampaignPageView(initial: URLSearchParams): void {
  const loader = document.querySelector<HTMLScriptElement>('script[data-dop-gtag="1"]');
  const measurementId = loader && new URL(loader.src).searchParams.get("id");
  if (!measurementId) return;

  const url = new URL(window.location.href);
  if (!campaignParams(url.searchParams).toString()) {
    initial.forEach((value, key) => url.searchParams.set(key, value));
  }

  window.gtag?.("event", "page_view", {
    send_to: measurementId,
    page_location: url.href,
  });
}
