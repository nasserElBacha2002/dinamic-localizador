import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createLocationZone,
  geocodeLocationZone,
  getLocationZones,
  getLocationZonesGeocodingSummary,
  searchLocationZones,
  updateLocationZone,
} from "../api/location-zones.api";
import type {
  CreateLocationZoneInput,
  LocationZone,
  ListLocationZonesFilters,
  SearchLocationZonesFilters,
  UpdateLocationZoneInput,
} from "../types/location-zone";
import { employeeKeys } from "../queryKeys/employees";
import { locationZoneKeys } from "../queryKeys/location-zones";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useOperationalQueryEnabled } from "./useOperationalQueryEnabled";

/**
 * DIN-595 (Q-21): una sola key por empresa para el catálogo de zonas. Siempre se pide con
 * `includeInactive=true` (mismo permiso en el backend) y las activas se filtran en el cliente con
 * el mismo criterio del repositorio (`clz.is_active = 1 AND lz.is_active = 1`).
 */
const LOCATION_ZONES_CATALOG_FILTERS: ListLocationZonesFilters = { includeInactive: true };

export const isLocationZoneActive = (zone: LocationZone): boolean =>
  zone.isActive !== false && zone.associationActive !== false;

const selectActiveLocationZones = (zones: LocationZone[]): LocationZone[] =>
  zones.filter(isLocationZoneActive);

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
