import { useEffect, useState } from "react";
import {
  fetchPublicCommercialCatalog,
  isPublicCatalogEnabled,
} from "../api/public-commercial-catalog.api";
import type { PublicCommercialCatalogPayload } from "../types/public-commercial-catalog";

export function usePublicCommercialCatalog() {
  const enabled = isPublicCatalogEnabled();
  const [data, setData] = useState<PublicCommercialCatalogPayload | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isError, setIsError] = useState(!enabled);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();

    fetchPublicCommercialCatalog(controller.signal)
      .then((catalog) => {
        setData(catalog);
        setIsLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIsError(true);
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [enabled]);

  return { data, isLoading, isError, enabled };
}