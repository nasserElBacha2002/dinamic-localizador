/**
 * DIN-594: una sola request a /settings en el detalle de operación (página + sección Equipo).
 */
import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import { mockApiModule, OPERATIONS_API_EXPORTS } from "../../test/mock-api-module";
import { setRuntimeCompanyId } from "../../api/company-path";
import { installLayoutPolyfills } from "../../test/layout-polyfills";

setRuntimeCompanyId("co-1");
installLayoutPolyfills();

const operationDetail = {
  id: "op-1",
  serviceId: "svc-1",
  operationKind: "ONE_TIME",
  scheduledStart: "2026-07-25T12:00:00.000Z",
  scheduledEnd: "2026-07-25T18:00:00.000Z",
  earlyToleranceMinutes: 15,
  lateToleranceMinutes: 10,
  status: "SCHEDULED",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  service: {
    id: "svc-1",
    name: "Sucursal Centro",
    address: "Av. Corrientes 1234",
    neighborhood: null,
    locality: null,
    serviceFormat: null,
    latitude: -34.6,
    longitude: -58.4,
    allowedRadiusMeters: 150,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  assignedEmployees: [],
  attendanceRecordsCount: 0,
};

let settingsCalls = 0;
let operationDelayMs = 0;
let storedAllowManualCorrections = false;

const buildSettings = () => ({
  companyId: "co-1",
  operationTimezone: "America/Argentina/Buenos_Aires",
  defaultRadiusMeters: 150,
  lateGraceMinutes: 15,
  earlyLeaveToleranceMinutes: 15,
  requireCheckoutLocation: true,
  allowManualAttendanceCorrections: storedAllowManualCorrections,
  defaultEarlyArrivalToleranceMinutes: 60,
  defaultLateArrivalToleranceMinutes: 90,
  defaultOperationStartTime: null,
  defaultOperationEndTime: null,
  geofenceReviewMarginMeters: 30,
  confirmationReminderEnabled: false,
  confirmationReminderHoursBefore: 2,
  pendingOperationExpirationHours: 12,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

mockApiModule(
  "api/operations.api",
  {
    getOperationById: async () => {
      await delay(operationDelayMs);
      return operationDetail;
    },
    getOperationWorkdays: async () => [],
    getOperationEmployees: async () => [],
  },
  OPERATIONS_API_EXPORTS,
);

mockApiModule("api/company-users.api", {
  getCompanyMembership: async () => ({
    companyId: "co-1",
    companyName: "Empresa Test",
    role: "ADMIN",
    isPlatformAdmin: false,
    permissions: ["operations:manage", "operations:read", "attendance:read"],
  }),
  getCompanyUsers: async () => ({ data: [], meta: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 } }),
  getCompanyUserById: async () => {
    throw new Error("not used");
  },
  createCompanyUser: async () => {
    throw new Error("not used");
  },
  updateCompanyUser: async () => {
    throw new Error("not used");
  },
  deactivateCompanyUser: async () => {
    throw new Error("not used");
  },
  getActiveCompanyMembershipPath: () => null,
});

mockApiModule("api/company-settings.api", {
  getCompanySettings: async () => {
    settingsCalls += 1;
    return buildSettings();
  },
  updateCompanySettings: async (input: { allowManualAttendanceCorrections?: boolean }) => {
    storedAllowManualCorrections =
      input.allowManualAttendanceCorrections ?? storedAllowManualCorrections;
    return buildSettings();
  },
  normalizeCompanySettings: (raw: unknown) => raw,
});

mockApiModule("api/company-modules.api", {
  getCompanyModules: async () => [
    { moduleKey: "attendance", isEnabled: true },
    { moduleKey: "operations", isEnabled: true },
  ],
  updateCompanyModules: async () => [],
});

mockApiModule("api/company-work-schedule.api", {
  getCompanyWorkSchedule: async () => ({
    timezone: "America/Argentina/Buenos_Aires",
    days: [],
  }),
  updateCompanyWorkSchedule: async () => {
    throw new Error("not used");
  },
});

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { Route, Routes } from "react-router";

let renderPage: typeof import("../../test/render-page").renderPage;
let OperationDetailPage: React.ComponentType;

before(async () => {
  ({ renderPage } = await import("../../test/render-page"));
  ({ OperationDetailPage } = await import("./OperationDetailPage"));
  settingsHooks = await import("../../hooks/useCompanySettings");
});

afterEach(() => {
  cleanup();
});

type SettingsHooks = typeof import("../../hooks/useCompanySettings");
let settingsHooks: SettingsHooks;


function EnableManualCorrectionsButton() {
  const mutation = settingsHooks.useUpdateCompanySettings();
  return (
    <button
      type="button"
      onClick={() => mutation.mutate({ allowManualAttendanceCorrections: true })}
    >
      Habilitar correcciones manuales
    </button>
  );
}

describe("DIN-594: /settings una sola vez en el detalle de operación", () => {
  for (const delayMs of [0, 150]) {
    it(`hace 1 sola request a /settings cuando la sección Equipo monta (operación demorada ${delayMs} ms)`, async () => {
      settingsCalls = 0;
      operationDelayMs = delayMs;
      const view = renderPage(
        <Routes>
          <Route path="/operations/:id" element={<OperationDetailPage />} />
        </Routes>,
        { route: "/operations/op-1" },
      );

      await waitFor(() => {
        assert.ok(view.getByText("Cobertura y asignaciones"));
      });
      await delay(400);

      assert.equal(settingsCalls, 1);
    });
  }

  it("la caché de settings se actualiza después de una mutación de settings", async () => {
    settingsCalls = 0;
    storedAllowManualCorrections = false;
    const view = renderPage(
      <>
        <EnableManualCorrectionsButton />
        <Routes>
          <Route path="/operations/:id" element={<OperationDetailPage />} />
        </Routes>
      </>,
      { route: "/operations/op-1" },
    );

    await waitFor(() => {
      assert.ok(view.getByText("Cobertura y asignaciones"));
    });
    await delay(300);
    assert.equal(settingsCalls, 1);
    const key = settingsHooks.companySettingsQueryKey("co-1");
    assert.equal(
      view.queryClient.getQueryData<{ allowManualAttendanceCorrections: boolean }>(key)
        ?.allowManualAttendanceCorrections,
      false,
    );

    view.getByRole("button", { name: "Habilitar correcciones manuales" }).click();

    await waitFor(() => {
      assert.equal(
        view.queryClient.getQueryData<{ allowManualAttendanceCorrections: boolean }>(key)
          ?.allowManualAttendanceCorrections,
        true,
      );
    });
  });
});
