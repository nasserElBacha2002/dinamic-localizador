import { useEffect, useState } from "react";
import {
  fetchPublicTrialRegistrationStatus,
  isPublicTrialRegistrationEnabled,
} from "../api/public-trial-registration.api";
import type { PublicTrialRegistrationStatus } from "../api/public-trial-registration.api";

export function usePublicTrialRegistration() {
  const enabled = isPublicTrialRegistrationEnabled();
  const [data, setData] = useState<PublicTrialRegistrationStatus | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isError, setIsError] = useState(!enabled);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const controller = new AbortController();
    fetchPublicTrialRegistrationStatus(controller.signal)
      .then((status) => {
        setData(status);
        setIsLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIsError(true);
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [enabled]);

  const ready = enabled && !isLoading && !isError && Boolean(data?.enabled && data?.available);

  return { data, isLoading, isError, enabled, ready };
}