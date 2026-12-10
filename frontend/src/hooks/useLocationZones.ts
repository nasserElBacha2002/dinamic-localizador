import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createLocationZone,
  geocodeLocationZone,
  getLocationZoneOptions,
  getLocationZones,
  getLocationZonesGeocodingSummary,
  searchLocationZones,
  updateLocationZone,
} from "../api/location-zones.api";
import type {
  CreateLocationZoneInput,
  LocationZone,
  LocationZoneOptionItem,
  ListLocationZoneOptionsFilters,
  ListLocationZonesFilters,
  LocationZoneOptionsListKey,
  SearchLocationZonesFilters,
  UpdateLocationZoneInput,
} from "../types/location-zone";
import { employeeKeys } from "../queryKeys/employees";
import { locationZoneKeys } from "../queryKeys/location-zones";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useOperationalQueryEnabled } from "./useOperationalQueryEnabled";

/**
 * DIN-595 (Q-21) + DIN-597: una key de listado por variante (full u options) y empresa.
 * Siempre se pide con `includeInactive=true`; las activas se filtran en el cliente (`select`).
 */
const LOCATION_ZONES_CATALOG_FILTERS: ListLocationZonesFilters = { includeInactive: true };

const LOCATION_ZONE_OPTIONS_CATALOG_FILTERS: LocationZoneOptionsListKey = {
  includeInactive: true,
  view: "options",
};

const LOCATION_ZONE_OPTIONS_HTTP_FILTERS: ListLocationZoneOptionsFilters = {
  includeInactive: true,
};

export const isLocationZoneActive = (zone: LocationZone): boolean =>
  zone.isActive !== false && zone.associationActive !== false;

const selectActiveLocationZones = (zones: LocationZone[]): LocationZone[] =>
  zones.filter(isLocationZoneActive);

const selectActiveLocationZoneOptions = (zones: LocationZoneOptionItem[]): LocationZoneOptionItem[] =>
  zones.filter((zone) => zone.isActive !== false);

export function useLocationZones(
  filters: ListLocationZonesFilters = {},
  extraEnabled = true,
) {
  const { companyId, enabled } = useOperationalQueryEnabled(extraEnabled);

  return useQuery({
    queryKey: locationZoneKeys.list(companyId, LOCATION_ZONES_CATALOG_FILTERS),
    queryFn: () => getLocationZones(LOCATION_ZONES_CATALOG_FILTERS),
    select: filters.includeInactive ? undefined : selectActiveLocationZones,
    enabled,
    staleTime: QUERY_STALE_TIMES.locationZones,
  });
}

export function useLocationZoneOptions(
  filters: ListLocationZoneOptionsFilters = {},
  extraEnabled = true,
) {
  const { companyId, enabled } = useOperationalQueryEnabled(extraEnabled);

  return useQuery({
    queryKey: locationZoneKeys.list(companyId, LOCATION_ZONE_OPTIONS_CATALOG_FILTERS),
    queryFn: () => getLocationZoneOptions(LOCATION_ZONE_OPTIONS_HTTP_FILTERS),
    select: filters.includeInactive ? undefined : selectActiveLocationZoneOptions,
    enabled,
    staleTime: QUERY_STALE_TIMES.locationZones,
  });
}

export function useSearchLocationZones(
  filters: SearchLocationZonesFilters,
  extraEnabled = true,
) {
  const { companyId, enabled } = useOperationalQueryEnabled(extraEnabled);
  const q = filters.q.trim();

  return useQuery({
    queryKey: locationZoneKeys.search(companyId, { ...filters, q }),
    queryFn: () => searchLocationZones({ ...filters, q }),
    enabled: enabled && q.length >= 1,
  });
}

export function useLocationZonesGeocodingSummary(extraEnabled = true) {
  const { companyId, enabled } = useOperationalQueryEnabled(extraEnabled);

  return useQuery({
    queryKey: locationZoneKeys.geocodingSummary(companyId),
    queryFn: () => getLocationZonesGeocodingSummary(),
    enabled,
  });
}

export function useCreateLocationZone() {
  const queryClient = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();

  return useMutation({
    mutationFn: (input: CreateLocationZoneInput) => createLocationZone(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: locationZoneKeys.lists(companyId) }),
        queryClient.invalidateQueries({ queryKey: locationZoneKeys.searches(companyId) }),
        queryClient.invalidateQueries({
          queryKey: locationZoneKeys.geocodingSummary(companyId),
        }),
      ]);
    },
  });
}

export function useUpdateLocationZone() {
  const queryClient = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();

  return useMutation({
    mutationFn: ({
      zoneId,
      input,
    }: {
      zoneId: string;
      input: UpdateLocationZoneInput;
    }) => updateLocationZone(zoneId, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: locationZoneKeys.lists(companyId) }),
        queryClient.invalidateQueries({ queryKey: locationZoneKeys.searches(companyId) }),
        queryClient.invalidateQueries({
          queryKey: locationZoneKeys.geocodingSummary(companyId),
        }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.lists(companyId) }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.details(companyId) }),
      ]);
    },
  });
}

export function useGeocodeLocationZone() {
  const queryClient = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();

  return useMutation({
    mutationFn: ({ zoneId, force }: { zoneId: string; force?: boolean }) =>
      geocodeLocationZone(zoneId, { force }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: locationZoneKeys.lists(companyId) }),
        queryClient.invalidateQueries({
          queryKey: locationZoneKeys.geocodingSummary(companyId),
        }),
      ]);
    },
  });
}
