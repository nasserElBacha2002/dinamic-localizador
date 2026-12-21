import { useEffect, useState } from "react";
import {
  fetchPublicLaunchPromotion,
  isPublicLaunchPromotionEnabled,
  type PublicLaunchPromotionResponse,
} from "../api/public-launch-promotion.api";

export function usePublicLaunchPromotion(promotionCode?: string) {
  const enabled = isPublicLaunchPromotionEnabled();
  const [data, setData] = useState<PublicLaunchPromotionResponse | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isError, setIsError] = useState(!enabled);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const controller = new AbortController();
    fetchPublicLaunchPromotion(promotionCode, controller.signal)
      .then((response) => {
        setData(response);
        setIsLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIsError(true);
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [enabled, promotionCode]);

  const ready =
    enabled &&
    !isLoading &&
    !isError &&
    Boolean(data?.available && data.promotion?.registrationEligible);

  return { data, isLoading, isError, enabled, ready };
}