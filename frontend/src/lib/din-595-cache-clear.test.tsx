import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: () => undefined,
});

/** DIN-595: limpieza de caché (logout, 401, cambio de empresa/rol), filtros Q-21 y avisos de IA. Todo con mocks. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import React from "react";
import { apiClient } from "../api/client";
import { clearActiveCompanyId, setRuntimeCompanyId } from "../api/company-path";
import { scopedApiClient } from "../api/scoped-client";
import { clearStoredToken, setStoredToken } from "../api/token-storage";
import { OperationAiRecommendationsPanel } from "../components/operations/OperationAiRecommendationsPanel";
import { shouldClearQueryCacheOnMembershipChange } from "../context/company-cache";
import { AuthProvider } from "../context/AuthContext";
import { CompanyContext } from "../context/company-context";
import { CompanyProvider } from "../context/CompanyContext";
import { AuthContext, type AuthContextValue } from "../context/auth-context";
import { isAbsenceRequestDependentKey } from "../hooks/useAbsences";
import { absenceKeys } from "../api/absence-query-keys";
import { isAiRecommendationBlocked } from "../hooks/useAiRecommendationsAccess";
import { useAuth } from "../hooks/useAuth";
import { useCompany } from "../hooks/useCompany";
import { employeeOperationalAccessKey } from "../hooks/useEmployeeOperationalAccess";
import { useEmployeeCategories } from "../hooks/useEmployeeCategories";
import { useLocationZones } from "../hooks/useLocationZones";
import { queryClient as appQueryClient } from "../lib/query-client";
import type { CompanyMembershipSummary } from "../types/company";

const member = (companyId: string, role = "ADMIN"): CompanyMembershipSummary => ({
  companyId,
  companyName: companyId,
  role,
  isDefault: false,
  status: "ACTIVE",
});

describe("DIN-595 shouldClearQueryCacheOnMembershipChange", () => {
  it("no limpia si no había empresa previa", () => {
    assert.equal(shouldClearQueryCacheOnMembershipChange(null, member("a")), false);
  });
  it("no limpia si empresa y rol no cambian", () => {
    assert.equal(shouldClearQueryCacheOnMembershipChange(member("a"), member("a")), false);
  });
  it("limpia si cambia la empresa, el rol o se pierde la empresa", () => {
    assert.equal(shouldClearQueryCacheOnMembershipChange(member("a"), member("b")), true);
    assert.equal(shouldClearQueryCacheOnMembershipChange(member("a", "ADMIN"), member("a", "VIEWER")), true);
    assert.equal(shouldClearQueryCacheOnMembershipChange(member("a"), null), true);
  });
});

describe("DIN-595 isAbsenceRequestDependentKey", () => {
  it("no invalida types, calendars ni calculate; sí listas, detalles y balances", () => {
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.types("c1")), false);
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.calendarDefault("c1")), false);
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.calculate("c1", { a: 1 })), false);
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.list("c1", {} as never)), true);
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.detail("c1", "r1")), true);
    assert.equal(isAbsenceRequestDependentKey(absenceKeys.balances("c1", "e1", 2026)), true);
  });
});

describe("DIN-595 isAiRecommendationBlocked", () => {
  it("bloquea prueba y prueba vencida; no bloquea NONE ni datos ausentes", () => {
    assert.equal(isAiRecommendationBlocked("TRIAL_LIMITS"), true);
    assert.equal(isAiRecommendationBlocked("TRIAL_EXPIRED_READ_ONLY"), true);
    assert.equal(isAiRecommendationBlocked("NONE"), false);
    assert.equal(isAiRecommendationBlocked(undefined), false);
    assert.equal(isAiRecommendationBlocked(null), false);
  });
});

describe("DIN-595 logout / 401 / cambio de empresa vacían la caché", () => {
  const originalPost = apiClient.post;
  const originalGet = apiClient.get;
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    appQueryClient.clear();
    clearStoredToken();
  });
  afterEach(() => {
    apiClient.post = originalPost;
    apiClient.get = originalGet;
    apiClient.defaults.adapter = originalAdapter;
    appQueryClient.clear();
    clearStoredToken();
    clearActiveCompanyId();
    cleanup();
  });

  const authWrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={appQueryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );

  it("logout manual", async () => {
    setStoredToken("tok");
    apiClient.get = (async () => ({ data: { data: { id: "u1" } } })) as never;
    apiClient.post = (async () => ({ data: {} })) as never;
    appQueryClient.setQueryData(["employees", "company-1"], [{ id: "x" }]);
    const view = renderHook(() => useAuth(), { wrapper: authWrapper });
    await waitFor(() => assert.equal(view.result.current.isLoading, false));
    appQueryClient.setQueryData(["employees", "company-1"], [{ id: "x" }]);
    act(() => view.result.current.logout());
    await waitFor(() => assert.equal(view.result.current.token, null));
    assert.equal(appQueryClient.getQueryCache().getAll().length, 0);
  });

  it("401 del interceptor cierra sesión y vacía la caché", async () => {
    setStoredToken("tok");
    apiClient.get = (async () => ({ data: { data: { id: "u1" } } })) as never;
    apiClient.post = (async () => ({ data: {} })) as never;
    const view = renderHook(() => useAuth(), { wrapper: authWrapper });
    await waitFor(() => assert.equal(view.result.current.isLoading, false));
    appQueryClient.setQueryData(["employees", "company-1"], [{ id: "x" }]);
    apiClient.get = originalGet;
    apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError("no autorizado", "ERR_BAD_REQUEST", config, null, {
        status: 401,
        statusText: "Unauthorized",
        headers: {},
        config,
        data: { error: { code: "INVALID_TOKEN" } },
      });
    };
    await assert.rejects(apiClient.get("cualquier-cosa"));
    await waitFor(() => assert.equal(view.result.current.token, null));
    assert.equal(appQueryClient.getQueryCache().getAll().length, 0);
  });

  it("selectCompany vacía la caché de la empresa anterior", async () => {
    const auth: AuthContextValue = {
      user: { id: "u1", email: "a@x.com", name: "A", role: "ADMIN", isPlatformAdmin: false },
      token: "t",
      isLoading: false,
      isAuthenticated: true,
      login: async () => ({ requiresTwoFactor: false, token: "t", user: auth.user! }),
      completeTwoFactorLogin: () => undefined,
      logout: () => undefined,
    };
    apiClient.get = (async () => ({ data: { data: [member("a"), member("b")] } })) as never;
    const view = renderHook(() => useCompany(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <AuthContext.Provider value={auth}>
          <CompanyProvider>{children}</CompanyProvider>
        </AuthContext.Provider>
      ),
    });
    await waitFor(() => assert.equal(view.result.current.companies.length, 2));
    appQueryClient.setQueryData(["employees", "a"], [{ id: "x" }]);
    act(() => view.result.current.selectCompany("b"));
    assert.equal(appQueryClient.getQueryCache().getAll().length, 0);
    assert.equal(view.result.current.activeCompany?.companyId, "b");
  });
});

describe("DIN-595 Q-21: una key por variante de listado (full/options), filtro en el cliente", () => {
  const originalGet = scopedApiClient.get;
  let urls: string[] = [];
  let client: QueryClient;

  beforeEach(() => {
    urls = [];
    setRuntimeCompanyId("company-1");
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    scopedApiClient.get = (async (url: string, config?: { params?: Record<string, unknown> }) => {
      urls.push(`${url}?${JSON.stringify(config?.params ?? {})}`);
      if (url === "location-zones") {
        return {
          data: {
            data: [
              { id: "z1", name: "A", isActive: true, associationActive: true },
              { id: "z2", name: "B", isActive: false, associationActive: true },
              { id: "z3", name: "C", isActive: true, associationActive: false },
            ],
          },
        };
      }
      return {
        data: {
          data: [
            { id: "c1", name: "A", isActive: true },
            { id: "c2", name: "B", isActive: false },
          ],
        },
      };
    }) as never;
  });
  afterEach(() => {
    scopedApiClient.get = originalGet;
    client.clear();
    clearActiveCompanyId();
    cleanup();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <CompanyContext.Provider
        value={{
          companies: [member("company-1")],
          activeCompany: member("company-1"),
          isLoading: false,
          isReady: true,
          requiresSelection: false,
          hasNoCompanies: false,
          selectCompany: () => {},
          refreshCompanies: async () => {},
          clearActiveCompany: () => {},
        }}
      >
        {children}
      </CompanyContext.Provider>
    </QueryClientProvider>
  );

  it("zonas: activas e inactivas salen de un solo request con includeInactive=true", async () => {
    const view = renderHook(
      () => ({
        active: useLocationZones({ includeInactive: false }),
        all: useLocationZones({ includeInactive: true }),
      }),
      { wrapper },
    );
    await waitFor(() => assert.equal(view.result.current.all.isSuccess, true));
    assert.deepEqual(
      view.result.current.active.data?.map((z) => z.id),
      ["z1"],
    );
    assert.equal(view.result.current.all.data?.length, 3);
    assert.equal(urls.length, 1);
    assert.match(urls[0], /"includeInactive":"true"/);
  });

  it("categorías: un solo request y filtro de activas en el cliente", async () => {
    const view = renderHook(
      () => ({
        active: useEmployeeCategories({ includeInactive: false }),
        all: useEmployeeCategories({ includeInactive: true }),
      }),
      { wrapper },
    );
    await waitFor(() => assert.equal(view.result.current.all.isSuccess, true));
    assert.deepEqual(
      view.result.current.active.data?.map((c) => c.id),
      ["c1"],
    );
    assert.equal(view.result.current.all.data?.length, 2);
    assert.equal(urls.length, 1);
  });
});

describe("DIN-595 Q-35: panel de IA bloqueado no pide recomendaciones", () => {
  const originalGet = scopedApiClient.get;
  let calls = 0;
  beforeEach(() => {
    calls = 0;
    setRuntimeCompanyId("company-1");
    scopedApiClient.get = (async () => {
      calls += 1;
      return { data: { data: { recommendations: [] } } };
    }) as never;
  });
  afterEach(() => {
    scopedApiClient.get = originalGet;
    clearActiveCompanyId();
    cleanup();
  });

  const renderPanel = (aiBlocked: boolean) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyContext.Provider
          value={{
            companies: [member("company-1")],
            activeCompany: member("company-1"),
            isLoading: false,
            isReady: true,
            requiresSelection: false,
            hasNoCompanies: false,
            selectCompany: () => {},
            refreshCompanies: async () => {},
            clearActiveCompany: () => {},
          }}
        >
          <MantineProvider>
            <OperationAiRecommendationsPanel
              operationId="op-1"
              operationKind="ONE_TIME"
              operationWorkDate="2026-12-10"
              excludeEmployeeIds={[]}
              enabled
              aiBlocked={aiBlocked}
              onAssign={async () => ({ status: "success", added: [], skipped: [] })}
            />
          </MantineProvider>
        </CompanyContext.Provider>
      </QueryClientProvider>,
    );

  it("aiBlocked: muestra el aviso y no hace requests", async () => {
    const view = renderPanel(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.ok(view.getByText(/no están disponibles durante la prueba/));
    assert.equal(calls, 0);
  });

  it("sin aiBlocked: sí pide recomendaciones", async () => {
    renderPanel(false);
    await waitFor(() => assert.ok(calls >= 1));
  });
});

describe("DIN-595 criterio 2: keys con empresa", () => {
  it("employee-operational-access incluye la empresa", () => {
    assert.notDeepEqual(
      employeeOperationalAccessKey("company-1", "emp-1"),
      employeeOperationalAccessKey("company-2", "emp-1"),
    );
  });
});
