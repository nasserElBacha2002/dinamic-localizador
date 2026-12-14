import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { Request, Response } from "express";
import type { CompanyLocationZoneView } from "../types/location-zone";
import { locationZoneService } from "../services/locations/location-zone.service";
import { locationZoneController } from "./location-zone.controller";

const companyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const zoneFixture: CompanyLocationZoneView = {
  id: "zone-1",
  companyId,
  associationId: "assoc-1",
  associationActive: true,
  globalIsActive: true,
  name: "Caballito",
  normalizedName: "caballito",
  locality: "CABA",
  normalizedLocality: "caba",
  centroidLatitude: -34.62,
  centroidLongitude: -58.44,
  geocodingStatus: "RESOLVED",
  geocodingSource: "AUTO",
  geocodedAt: "2026-01-01T00:00:00.000Z",
  geocodingLastError: null,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  assignedEmployeesCount: 2,
};

const mockResponse = (): { res: Response; readBody: () => unknown; readStatus: () => number } => {
  let statusCode = 0;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  return { res, readBody: () => body, readStatus: () => statusCode };
};

const baseReq = (extras: Partial<Request> = {}): Request =>
  ({
    companyId,
    validatedQuery: { includeInactive: false },
    ...extras,
  }) as unknown as Request;

describe("locationZoneController.list (DIN-597)", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("returns the unchanged full envelope when view is omitted", async () => {
    mock.method(locationZoneService, "list", async () => [zoneFixture]);
    const { res, readBody, readStatus } = mockResponse();

    await locationZoneController.list(baseReq(), res);

    assert.equal(readStatus(), 200);
    assert.deepEqual(readBody(), { data: [zoneFixture] });
  });

  it("returns options projection when view=options", async () => {
    mock.method(locationZoneService, "list", async () => [zoneFixture]);
    const { res, readBody, readStatus } = mockResponse();

    await locationZoneController.list(
      baseReq({ validatedQuery: { includeInactive: true, view: "options" } }),
      res,
    );

    assert.equal(readStatus(), 200);
    const row = (readBody() as { data: Record<string, unknown>[] }).data[0];
    assert.deepEqual(Object.keys(row ?? {}).sort(), ["id", "isActive", "locality", "name"]);
    assert.equal(row?.name, "Caballito");
    assert.equal(row?.isActive, true);
  });
});