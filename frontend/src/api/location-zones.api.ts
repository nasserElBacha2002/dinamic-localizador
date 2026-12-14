import type { SingleResponse } from "../types/api";
import type {
  CreateLocationZoneInput,
  ListLocationZoneOptionsFilters,
  ListLocationZonesFilters,
  LocationZone,
  LocationZoneGeocodingSummary,
  LocationZoneOptionItem,
  SearchLocationZonesFilters,
  UpdateLocationZoneInput,
} from "../types/location-zone";
import { buildParams } from "./client";
import { scopedApiClient } from "./scoped-client";

export async function getLocationZones(
  filters: ListLocationZonesFilters = {},
): Promise<LocationZone[]> {
  const { data } = await scopedApiClient.get<SingleResponse<LocationZone[]>>("location-zones", {
    params: buildParams({
      includeInactive: filters.includeInactive ? "true" : undefined,
    }),
  });
  return data.data;
}

export async function getLocationZoneOptions(
  filters: ListLocationZoneOptionsFilters = {},
): Promise<LocationZoneOptionItem[]> {
  const { data } = await scopedApiClient.get<SingleResponse<LocationZoneOptionItem[]>>(
    "location-zones",
    {
      params: buildParams({
        includeInactive: filters.includeInactive ? "true" : undefined,
        view: "options",
      }),
    },
  );
  return data.data;
}

export async function searchLocationZones(
  filters: SearchLocationZonesFilters,
): Promise<LocationZone[]> {
  const { data } = await scopedApiClient.get<SingleResponse<LocationZone[]>>(
    "location-zones/search",
    {
      params: buildParams({
        q: filters.q,
        locality: filters.locality,
        limit: filters.limit,
      }),
    },
  );
  return data.data;
}

export async function getLocationZonesGeocodingSummary(): Promise<LocationZoneGeocodingSummary> {
  const { data } = await scopedApiClient.get<SingleResponse<LocationZoneGeocodingSummary>>(
    "location-zones/geocoding-summary",
  );
  return data.data;
}

export async function createLocationZone(input: CreateLocationZoneInput): Promise<LocationZone> {
  const { data } = await scopedApiClient.post<SingleResponse<LocationZone>>("location-zones", input);
  return data.data;
}

export async function updateLocationZone(
  zoneId: string,
  input: UpdateLocationZoneInput,
): Promise<LocationZone> {
  const { data } = await scopedApiClient.patch<SingleResponse<LocationZone>>(
    `location-zones/${zoneId}`,
    input,
  );
  return data.data;
}

export async function geocodeLocationZone(
  zoneId: string,
  input: { force?: boolean } = {},
): Promise<LocationZone> {
  const { data } = await scopedApiClient.post<SingleResponse<LocationZone>>(
    `location-zones/${zoneId}/geocode`,
    input,
  );
  return data.data;
}
