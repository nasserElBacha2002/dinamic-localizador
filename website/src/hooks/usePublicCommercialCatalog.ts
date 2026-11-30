import { useEffect, useState } from "react";
import {
  fetchPublicCommercialCatalog,
  isPublicCatalogEnabled,
} from "../api/public-commercial-catalog.api";
import type { PublicCommercialCatalogPayload } from "../types/public-commercial-catalog";

export function usePublicCommercialCatalog() {
  const [data, setData] = useState<PublicCommercialCatalogPayload | null>(null);
  const [isLoading, setIsLoading] = useState(isPublicCatalogEnabled());
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!isPublicCatalogEnabled()) {
      setIsLoading(false);
      setIsError(true);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setIsError(false);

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
  }, []);

  return { data, isLoading, isError, enabled: isPublicCatalogEnabled() };
}