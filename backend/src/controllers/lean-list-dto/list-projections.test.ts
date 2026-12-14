import assert from "node:assert/strict";
import zlib from "node:zlib";
import { describe, it } from "node:test";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import type { CompanyModuleDto } from "../../types/company";
import type { Client } from "../../types/domain";
import type { CompanyLocationZoneView } from "../../types/location-zone";
import {
  toClientListItem,
  toCompanyModuleListItem,
  toEmployeeCategoryListItem,
  toLocationZoneOptionItem,
} from "./list-projections";

const gzipSimBytes = (payload: unknown): number =>
  zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 6 }).length;

const rawBytes = (payload: unknown): number => Buffer.from(JSON.stringify(payload)).length;

describe("lean list projections (controller scope)", () => {
  it("C-09 projection is smaller than full module rows", () => {
    const full = {
      data: ALL_COMPANY_MODULE_KEYS.map(
        (moduleKey): CompanyModuleDto => ({
          companyId: "co",
          moduleKey,
          isEnabled: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        }),
      ),
    };
    const lean = { data: full.data.map(toCompanyModuleListItem) };
    assert.ok(rawBytes(lean) < rawBytes(full));
    assert.ok(gzipSimBytes(lean) < gzipSimBytes(full));
  });

  it("C-15 projection is smaller for paginated client pages", () => {
    const row = (index: number): Client => ({
      id: `11111111-1111-4111-8111-1111111111${index}`,
      companyId: "co",
      name: `Cliente ${index}`,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      createdBy: null,
      updatedBy: null,
    });
    for (const limit of [10, 30]) {
      const full = {
        data: Array.from({ length: limit }, (_, index) => row(index)),
        meta: { page: 1, limit, total: limit * 2, totalPages: 2 },
      };
      const lean = { data: full.data.map(toClientListItem), meta: full.meta };
      assert.ok(rawBytes(lean) < rawBytes(full), `limit=${limit}`);
    }
  });

  it("DIN-597 options projection exposes only id, name, locality, isActive", () => {
    const zone: CompanyLocationZoneView = {
      id: "zone-1",
      companyId: "co",
      associationId: "assoc-1",
      associationActive: true,
      globalIsActive: true,
      name: "Caballito",
      normalizedName: "caballito",
      locality: "CABA",
      normalizedLocality: "caba",
      centroidLatitude: -34.6,
      centroidLongitude: -58.44,
      geocodingStatus: "RESOLVED",
      geocodingSource: "AUTO",
      geocodedAt: "2026-01-01T00:00:00.000Z",
      geocodingLastError: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      assignedEmployeesCount: 4,
    };
    const lean = toLocationZoneOptionItem(zone);
    assert.deepEqual(Object.keys(lean).sort(), ["id", "isActive", "locality", "name"]);
    assert.equal(lean.id, zone.id);
    assert.equal(lean.name, zone.name);
    assert.equal(lean.locality, zone.locality);
    assert.equal(lean.isActive, true);
  });

  it("DIN-597 effective isActive is false when global or association is inactive", () => {
    const base: CompanyLocationZoneView = {
      id: "zone-1",
      companyId: "co",
      associationId: "assoc-1",
      associationActive: true,
      globalIsActive: true,
      name: "Caballito",
      normalizedName: "caballito",
      locality: null,
      normalizedLocality: "",
      centroidLatitude: null,
      centroidLongitude: null,
      geocodingStatus: null,
      geocodingSource: null,
      geocodedAt: null,
      geocodingLastError: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    assert.equal(toLocationZoneOptionItem({ ...base, isActive: false }).isActive, false);
    assert.equal(toLocationZoneOptionItem({ ...base, associationActive: false }).isActive, false);
  });

  it("C-13 projection drops audit only", () => {
    const lean = toEmployeeCategoryListItem({
      id: "c1",
      companyId: null,
      name: "Titular",
      normalizedName: "titular",
      isSystem: true,
      isActive: true,
      assignedEmployeesCount: 2,
      createdAt: "t",
      updatedAt: "t",
    });
    assert.equal("createdAt" in lean, false);
    assert.equal(lean.assignedEmployeesCount, 2);
  });
});