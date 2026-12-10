import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: () => undefined,
});

/**
 * DIN-595: métricas de requests contadas con mocks (no son mediciones de producción).
 * Cada caso cuenta las llamadas a los clientes HTTP mockeados; nunca toca la red ni la DB.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MantineProvider } from "@mantine/core";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { apiClient } from "../api/client";
import { clearActiveCompanyId, setRuntimeCompanyId } from "../api/company-path";
import { scopedApiClient } from "../api/scoped-client";
import { AuthContext, type AuthContextValue } from "../context/auth-context";
import { CompanyContext } from "../context/company-context";
import type { CompanyMembershipSummary } from "../types/company";
import { ApiError } from "../utils/errors";
import { OperationInlineAiSuggestion } from "../components/operations/OperationInlineAiSuggestion";
import { useAbsenceAttachmentStorageHealth } from "../hooks/useAbsenceAttachments";
import { useAbsenceDurationPreview } from "../hooks/useAbsenceCalendar";
import { useAbsenceRequests, useAbsenceTypes, useCreateAbsenceRequest } from "../hooks/useAbsences";
import { useClients } from "../hooks/useClients";
import { useCompanyCommercialWorkspace } from "../hooks/useCompanyCommercialWorkspace";
import { useCompanyPermissions } from "../hooks/useCompanyUsers";
import { useEmployeeCategories } from "../hooks/useEmployeeCategories";
import { useLocationZoneOptions, useLocationZones } from "../hooks/useLocationZones";

const activeCompany = {
  companyId: "company-1",
  companyName: "Test Co",
  role: "ADMIN",
  isDefault: true,
  status: "ACTIVE",
} satisfies CompanyMembershipSummary;

const auth: AuthContextValue = {
  user: { id: "user-1", email: "a@example.com", name: "A", role: "ADMIN", isPlatformAdmin: false },
  token: "t",
  isLoading: false,
  isAuthenticated: true,
  login: async () => ({ requiresTwoFactor: false, token: "t", user: auth.user! }),
  completeTwoFactorLogin: () => undefined,
  logout: () => undefined,
};

let client: QueryClient;
const calls: string[] = [];
let workspaceRestriction = "NONE";

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <CompanyContext.Provider
          value={{
            companies: [activeCompany],
            activeCompany,
            isLoading: false,
            isReady: true,
            requiresSelection: false,
            hasNoCompanies: false,
            selectCompany: () => {},
            refreshCompanies: async () => {},
            clearActiveCompany: () => {},
          }}
        >
          <MantineProvider>{children}</MantineProvider>
        </CompanyContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

const count = (fragment: string) => calls.filter((url) => url.includes(fragment)).length;

const responseFor = (url: string): unknown => {
  if (url.includes("commercial-workspace")) {
    return { data: { billingPolicy: { operationalRestriction: workspaceRestriction } } };
  }
  if (url.endsWith("/me")) {
    return { data: { companyId: "company-1", role: "ADMIN", permissions: [] } };
  }
  if (url.includes("storage-health")) {
    return { data: { ok: true } };
  }
  if (url.includes("absence-requests/calculate")) {
    return { data: { days: 1 } };
  }
  if (url === "absence-requests" || url.startsWith("absence-requests?")) {
    return { data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } };
  }
  if (url.startsWith("clients")) {
    return { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 1 } };
  }
  return { data: [] };
};

describe("DIN-595 métricas de requests (tests con mocks)", () => {
  const original = {
    sGet: scopedApiClient.get,
    sPost: scopedApiClient.post,
    aGet: apiClient.get,
    aPost: apiClient.post,
  };

  beforeEach(() => {
    calls.length = 0;
    workspaceRestriction = "NONE";
    setRuntimeCompanyId("company-1");
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fakeGet = (async (url: string) => {
      calls.push(`GET ${url}`);
      if (url.includes("recommendations") && workspaceRestriction === "TRIAL_LIMITS") {
        throw new ApiError("prueba", "COMMERCIAL_TRIAL_RESTRICTED_AI", 403);
      }
      return { data: responseFor(url) };
    }) as typeof scopedApiClient.get;
    const fakePost = (async (url: string) => {
      calls.push(`POST ${url}`);
      if (url === "absence-requests") {
        return { data: { data: { id: "abs-1" } } };
      }
      return { data: responseFor(url) };
    }) as typeof scopedApiClient.post;
    scopedApiClient.get = fakeGet;
    scopedApiClient.post = fakePost;
    apiClient.get = fakeGet;
    apiClient.post = fakePost;
  });

  afterEach(() => {
    scopedApiClient.get = original.sGet;
    scopedApiClient.post = original.sPost;
    apiClient.get = original.aGet;
    apiClient.post = original.aPost;
    focusManager.setFocused(undefined);
    client.clear();
    clearActiveCompanyId();
    cleanup();
  });

  it("revisita: volver a montar las queries de catálogo/shell no repite requests", async () => {
    const useShell = () => {
      const zones = useLocationZones({ includeInactive: false });
      const categories = useEmployeeCategories({ includeInactive: false });
      const clients = useClients();
      const types = useAbsenceTypes();
      const me = useCompanyPermissions();
      const workspace = useCompanyCommercialWorkspace();
      const health = useAbsenceAttachmentStorageHealth();
      return [zones, categories, clients, types, me, workspace, health].every((q) => q.isSuccess);
    };
    const first = renderHook(useShell, { wrapper: Wrapper });
    await waitFor(() => assert.equal(first.result.current, true));
    const initial = calls.length;
    first.unmount();
    const second = renderHook(useShell, { wrapper: Wrapper });
    await waitFor(() => assert.equal(second.result.current, true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const revisit = calls.length - initial;
    console.log(`[DIN-595 métrica] revisita: iniciales=${initial} extra=${revisit}`);
    assert.equal(revisit, 0);
  });

  it("foco de pestaña: no repite requests de catálogo/shell frescos", async () => {
    const useShell = () => {
      const zones = useLocationZones({ includeInactive: false });
      const categories = useEmployeeCategories({ includeInactive: false });
      const clients = useClients();
      const types = useAbsenceTypes();
      const me = useCompanyPermissions();
      const workspace = useCompanyCommercialWorkspace();
      const health = useAbsenceAttachmentStorageHealth();
      return [zones, categories, clients, types, me, workspace, health].every(
        (q) => q.isSuccess && !q.isFetching,
      );
    };
    const view = renderHook(useShell, { wrapper: Wrapper });
    await waitFor(() => assert.equal(view.result.current, true));
    const initial = calls.length;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await waitFor(() => assert.equal(view.result.current, true));
    const onFocus = calls.length - initial;
    console.log(`[DIN-595 métrica] foco: iniciales=${initial} extra=${onFocus}`);
    assert.equal(onFocus, 0);
  });

  it("location-zones options: formulario en frío = 1 request (DIN-597)", async () => {
    const form = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
      wrapper: Wrapper,
    });
    await waitFor(() => assert.equal(form.result.current.isSuccess, true));
    const zones = count("location-zones");
    console.log(`[DIN-597 métrica] formulario frío: ${zones}`);
    assert.equal(zones, 1);
  });

  it("location-zones full: Ajustes en frío = 1 request (DIN-597)", async () => {
    const settings = renderHook(() => useLocationZones({ includeInactive: true }), {
      wrapper: Wrapper,
    });
    await waitFor(() => assert.equal(settings.result.current.isSuccess, true));
    const zones = count("location-zones");
    console.log(`[DIN-597 métrica] ajustes frío: ${zones}`);
    assert.equal(zones, 1);
  });

  it("location-zones: form + Ajustes combinados = 2 requests (DIN-597)", async () => {
    const form = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
      wrapper: Wrapper,
    });
    await waitFor(() => assert.equal(form.result.current.isSuccess, true));
    const settings = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper: Wrapper });
    await waitFor(() => assert.equal(settings.result.current.isSuccess, true));
    const zones = count("location-zones");
    console.log(`[DIN-597 métrica] form + ajustes: ${zones}`);
    assert.equal(zones, 2);
  });

  it("location-zones: 3 reaperturas de form con caché vigente = 1 request (DIN-597)", async () => {
    for (let i = 0; i < 3; i += 1) {
      const form = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
        wrapper: Wrapper,
      });
      await waitFor(() => assert.equal(form.result.current.isSuccess, true));
      form.unmount();
    }
    const zones = count("location-zones");
    console.log(`[DIN-597 métrica] form reapertura (caché): ${zones}`);
    assert.equal(zones, 1);
  });

  it("location-zones full: activas e inactivas siguen en un solo request (Q-21)", async () => {
    for (let i = 0; i < 2; i += 1) {
      const active = renderHook(() => useLocationZones({ includeInactive: false }), { wrapper: Wrapper });
      const all = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper: Wrapper });
      await waitFor(() => assert.equal(all.result.current.isSuccess, true));
      active.unmount();
      all.unmount();
    }
    const zones = count("location-zones");
    assert.equal(zones, 1);
  });

  it("alta de ausencia: refresca la lista sin repetir calculate ni absence-types", async () => {
    const input = {
      employeeId: "emp-1",
      absenceTypeId: "type-1",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      startPeriod: "FULL_DAY" as const,
      endPeriod: "FULL_DAY" as const,
    };
    const view = renderHook(
      () => ({
        types: useAbsenceTypes(),
        list: useAbsenceRequests({ page: 1, limit: 10 }),
        preview: useAbsenceDurationPreview(input as never),
        create: useCreateAbsenceRequest(),
      }),
      { wrapper: Wrapper },
    );
    await waitFor(() => {
      assert.equal(view.result.current.types.isSuccess, true);
      assert.equal(view.result.current.list.isSuccess, true);
      assert.equal(view.result.current.preview.isSuccess, true);
    });
    const before = calls.length;
    await act(async () => {
      await view.result.current.create.mutateAsync({} as never);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await waitFor(() => assert.equal(view.result.current.list.isFetching, false));
    const after = calls.slice(before);
    console.log(`[DIN-595 métrica] post-alta ausencia: ${after.length} -> ${after.join(", ")}`);
    assert.deepEqual(
      after.filter((call) => !call.startsWith("POST absence-requests") || call.includes("calculate")),
      after.filter((call) => call.startsWith("GET absence-requests")),
    );
    assert.equal(after.filter((call) => call.includes("absence-types")).length, 0);
    assert.equal(after.filter((call) => call.includes("calculate")).length, 0);
    assert.equal(after.filter((call) => call.startsWith("GET absence-requests")).length, 1);
  });

  it("prueba (TRIAL_LIMITS): la sugerencia de IA no pide recomendaciones (0 respuestas 403)", async () => {
    workspaceRestriction = "TRIAL_LIMITS";
    render(
      <Wrapper>
        <OperationInlineAiSuggestion
          operationId="op-1"
          operationKind="ONE_TIME"
          excludeEmployeeIds={[]}
          enabled
          aiBlocked
          onAssign={async () => ({ status: "success", added: [], skipped: [] })}
          onSeeMore={() => undefined}
        />
      </Wrapper>,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    const recommendations = count("recommendations");
    console.log(`[DIN-595 métrica] recomendaciones en prueba=${recommendations}`);
    assert.equal(recommendations, 0);
  });
});
