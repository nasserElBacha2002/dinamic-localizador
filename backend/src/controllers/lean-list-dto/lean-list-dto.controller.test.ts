import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { Request, Response } from "express";
import type { CompanyModuleDto } from "../../types/company";
import type { Client } from "../../types/domain";
import type { EmployeeCategory } from "../../types/employee-category";
import { companyModuleService } from "../../services/companies/company-module.service";
import { clientService } from "../../services/client.service";
import { employeeCategoryService } from "../../services/employees/employee-category.service";
import { absenceCalendarController } from "../absence-calendar.controller";
import { absenceRequestController } from "../absence-request.controller";
import { absenceTypeController } from "../absence-type.controller";
import { companyController } from "../company.controller";
import { clientController } from "../client.controller";
import { employeeCategoryController } from "../employee-category.controller";
import { absenceCalendarService } from "../../services/absence/absence-calendar.service";
import { absenceTypeRepository } from "../../repositories/absence/absence-type.repository";
import { absenceTypeService } from "../../services/absence/absence-type.service";
import type { CompanyWorkCalendar } from "../../types/absence-calendar";
import { AUDIT_FIELD_NAMES } from "./omit-audit";

const companyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const mockResponse = (): { res: Response; readBody: () => unknown; readStatus: () => number } => {
  let statusCode = 0;
  let body: unknown = null;
  const res = {
    setHeader() {
      return this;
    },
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
    validatedQuery: {},
    auth: { userId: "user-1" },
    ...extras,
  }) as unknown as Request;

const assertAuditFieldsAbsent = (row: Record<string, unknown>, label: string) => {
  for (const field of AUDIT_FIELD_NAMES) {
    assert.equal(field in row, false, `${label}: unexpected ${field}`);
  }
};

describe("lean list DTO controllers (unit)", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  describe("C-09 GET /companies/:id/modules", () => {
    it("omits all audit fields and preserves moduleKey, isEnabled, companyId", async () => {
      const modules: CompanyModuleDto[] = [
        {
          companyId,
          moduleKey: "attendance",
          isEnabled: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
        {
          companyId,
          moduleKey: "operations",
          isEnabled: false,
          createdAt: "2026-01-03T00:00:00.000Z",
          updatedAt: "2026-01-04T00:00:00.000Z",
        },
      ];
      mock.method(companyModuleService, "listModules", async () => modules);
      const { res, readBody, readStatus } = mockResponse();

      await companyController.listModules(baseReq(), res);

      assert.equal(readStatus(), 200);
      const data = (readBody() as { data: Array<Record<string, unknown>> }).data;
      assert.equal(data.length, 2);
      for (const row of data) {
        assertAuditFieldsAbsent(row, "C-09");
        assert.equal(row.companyId, companyId);
        assert.equal(typeof row.moduleKey, "string");
        assert.equal(typeof row.isEnabled, "boolean");
      }
      assert.equal(data[0]?.moduleKey, "attendance");
      assert.equal(data[1]?.isEnabled, false);
    });

    it("PATCH modules keeps full audit contract from service", async () => {
      const modules: CompanyModuleDto[] = [
        {
          companyId,
          moduleKey: "reports",
          isEnabled: false,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ];
      mock.method(companyModuleService, "updateModules", async () => modules);
      const { res, readBody } = mockResponse();

      await companyController.updateModules(
        { ...baseReq(), isPlatformAdmin: true, body: { modules: [] } } as Request,
        res,
      );

      const data = (readBody() as { data: CompanyModuleDto[] }).data;
      assert.equal(data[0]?.createdAt, modules[0]!.createdAt);
      assert.equal(data[0]?.updatedAt, modules[0]!.updatedAt);
    });
  });

  describe("C-15 GET /clients", () => {
    it("omits audit fields, preserves identity fields and pagination meta", async () => {
      const clients: Client[] = Array.from({ length: 3 }, (_, index) => ({
        id: `11111111-1111-4111-8111-11111111111${index}`,
        companyId,
        name: `Cliente ${index}`,
        isActive: index % 2 === 0,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        createdBy: `user-${index}`,
        updatedBy: null,
      }));
      mock.method(clientService, "list", async () => ({
        data: clients,
        meta: { page: 2, limit: 10, total: 42, totalPages: 5 },
      }));
      const { res, readBody } = mockResponse();

      await clientController.list(baseReq(), res);

      const payload = readBody() as {
        data: Array<Record<string, unknown>>;
        meta: Record<string, number>;
      };
      assert.deepEqual(payload.meta, { page: 2, limit: 10, total: 42, totalPages: 5 });
      assert.equal(payload.data.length, 3);
      for (const row of payload.data) {
        assertAuditFieldsAbsent(row, "C-15");
        assert.equal(row.companyId, companyId);
        assert.equal(typeof row.id, "string");
        assert.equal(typeof row.name, "string");
        assert.equal(typeof row.isActive, "boolean");
      }
    });

    it("GET /clients/:id keeps detail contract with audit fields", async () => {
      const client: Client = {
        id: "11111111-1111-4111-8111-111111111111",
        companyId,
        name: "Cliente Detalle",
        isActive: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        createdBy: "user-1",
        updatedBy: "user-2",
      };
      mock.method(clientService, "getById", async () => client);
      const { res, readBody } = mockResponse();

      await clientController.getById(
        { ...baseReq(), params: { clientId: client.id } } as unknown as Request,
        res,
      );

      const data = (readBody() as { data: Client }).data;
      assert.equal(data.createdAt, client.createdAt);
      assert.equal(data.updatedAt, client.updatedAt);
      assert.equal(data.createdBy, "user-1");
      assert.equal(data.updatedBy, "user-2");
    });

    it("POST /clients keeps mutation contract with audit fields", async () => {
      const created: Client = {
        id: "22222222-2222-4222-8222-222222222222",
        companyId,
        name: "Nuevo",
        isActive: true,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        createdBy: "user-1",
        updatedBy: null,
      };
      mock.method(clientService, "create", async () => created);
      const { res, readBody, readStatus } = mockResponse();

      await clientController.create({ ...baseReq(), body: { name: "Nuevo" } } as Request, res);

      assert.equal(readStatus(), 201);
      const data = (readBody() as { data: Client }).data;
      assert.equal(data.createdAt, created.createdAt);
      assert.equal(data.createdBy, "user-1");
    });
  });

  describe("C-13 GET /employee-categories", () => {
    it("omits audit fields and preserves catalog fields", async () => {
      const categories: EmployeeCategory[] = [
        {
          id: "cat-1",
          companyId: null,
          name: "Titular",
          normalizedName: "titular",
          isSystem: true,
          isActive: true,
          assignedEmployeesCount: 8,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ];
      mock.method(employeeCategoryService, "list", async () => categories);
      const { res, readBody } = mockResponse();

      await employeeCategoryController.list(baseReq(), res);

      const data = (readBody() as { data: Array<Record<string, unknown>> }).data;
      assert.equal(data.length, 1);
      const row = data[0]!;
      assertAuditFieldsAbsent(row, "C-13");
      assert.equal(row.name, "Titular");
      assert.equal(row.normalizedName, "titular");
      assert.equal(row.isSystem, true);
      assert.equal(row.isActive, true);
      assert.equal(row.companyId, null);
      assert.equal(row.assignedEmployeesCount, 8);
    });

    it("POST/PATCH keep full mutation contract", async () => {
      const created: EmployeeCategory = {
        id: "cat-new",
        companyId,
        name: "Custom",
        normalizedName: "custom",
        isSystem: false,
        isActive: true,
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      };
      const updated: EmployeeCategory = {
        ...created,
        isActive: false,
        updatedAt: "2026-04-02T00:00:00.000Z",
      };
      mock.method(employeeCategoryService, "create", async () => created);
      mock.method(employeeCategoryService, "update", async () => updated);

      const createRes = mockResponse();
      await employeeCategoryController.create(
        {
          ...baseReq(),
          companyRole: "OWNER",
          body: { name: "Custom" },
        } as unknown as Request,
        createRes.res,
      );
      const createBody = (createRes.readBody() as { data: EmployeeCategory }).data;
      assert.equal(createBody.createdAt, created.createdAt);

      const patchRes = mockResponse();
      await employeeCategoryController.update(
        {
          ...baseReq(),
          companyRole: "OWNER",
          params: { categoryId: created.id },
          body: { isActive: false },
        } as unknown as Request,
        patchRes.res,
      );
      const patchBody = (patchRes.readBody() as { data: EmployeeCategory }).data;
      assert.equal(patchBody.updatedAt, updated.updatedAt);
      assert.equal(patchBody.isActive, false);
    });
  });

  describe("subfase 3 (C-03, C-04, C-12)", () => {
    it("C-03 getDefault omits audit on calendar and weekdays", async () => {
      const calendar: CompanyWorkCalendar = {
        id: "cal-1",
        companyId,
        name: "Default",
        isDefault: true,
        timezone: "America/Argentina/Buenos_Aires",
        isActive: true,
        version: 2,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        weekdays: [
          {
            id: "wd-1",
            companyId,
            calendarId: "cal-1",
            dayOfWeek: 1,
            isWorkingDay: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-02T00:00:00.000Z",
          },
        ],
      };
      mock.method(absenceCalendarService, "getDefaultCalendar", async () => calendar);
      const { res, readBody } = mockResponse();
      await absenceCalendarController.getDefault(baseReq(), res);
      const data = (readBody() as { data: Record<string, unknown> }).data;
      assert.equal(data.version, 2);
      assert.equal("createdAt" in data, false);
      const weekdays = data.weekdays as Array<Record<string, unknown>>;
      assert.equal("createdAt" in weekdays[0]!, false);
    });

    it("C-04 listTypes is lean and PATCH keeps audit", async () => {
      const types = [
        {
          id: "type-1",
          code: "VACATION",
          name: "Vacaciones",
          description: null,
          requiresApproval: true,
          requiresAttachment: false,
          attachmentPolicy: "OPTIONAL" as const,
          deductsBalance: true,
          allowsHalfDay: true,
          dayCountingMode: "BUSINESS_DAYS" as const,
          calendarId: null,
          isActive: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ];
      mock.method(absenceTypeRepository, "listAll", async () => types);
      const listRes = mockResponse();
      await absenceRequestController.listTypes(
        { ...baseReq(), validatedQuery: { activeOnly: true } } as unknown as Request,
        listRes.res,
      );
      const row = (listRes.readBody() as { data: Array<Record<string, unknown>> }).data[0]!;
      assert.equal(row.code, "VACATION");
      assert.equal("createdAt" in row, false);

      mock.method(absenceTypeService, "update", async () => types[0]!);
      const patchRes = mockResponse();
      await absenceTypeController.update(
        {
          ...baseReq(),
          params: { id: "type-1" },
          body: { dayCountingMode: "CALENDAR_DAYS" },
        } as unknown as Request,
        patchRes.res,
      );
      const patched = (patchRes.readBody() as { data: { createdAt: string } }).data;
      assert.equal(patched.createdAt, types[0]!.createdAt);
    });

  });
});