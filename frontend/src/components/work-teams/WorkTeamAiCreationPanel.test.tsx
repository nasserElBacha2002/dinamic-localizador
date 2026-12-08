import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: () => undefined,
});

import assert from "node:assert/strict";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, it } from "node:test";
import React from "react";
import { clearActiveCompanyId, setRuntimeCompanyId } from "../../api/company-path";
import { scopedApiClient } from "../../api/scoped-client";
import { CompanyContext } from "../../context/company-context";
import type { CompanyMembershipSummary } from "../../types/company";
import type {
  RecommendationEmployeeSummary,
  TeamRecommendationMember,
  TeamRecommendationResponse,
} from "../../types/recommendation";
import { ApiError } from "../../utils/errors";
import { WorkTeamAiCreationPanel } from "./WorkTeamAiCreationPanel";

const activeCompany = {
  companyId: "company-1",
  companyName: "Test Co",
  role: "ADMIN",
  isDefault: true,
  status: "ACTIVE",
} satisfies CompanyMembershipSummary;

function emp(id: string, name: string): RecommendationEmployeeSummary {
  return {
    id,
    name,
    employeeType: "fijo",
    categoryId: null,
    categoryName: null,
  };
}

function member(id: string, name: string): TeamRecommendationMember {
  return {
    employee: emp(id, name),
    alreadyAssigned: false,
    locked: false,
    role: "SUGGESTED",
  };
}

const teamResponse = (locked: string[] = []): TeamRecommendationResponse => ({
  operationId: null,
  serviceId: null,
  algorithmVersion: "workforce-team-recommendation-v1",
  generatedAt: "2026-08-14T12:00:00.000Z",
  requestedTeamSize: 6,
  existingMemberCount: 0,
  lockedMemberCount: locked.length,
  slotsToFill: 6 - locked.length,
  candidateCount: 8,
  pairCount: 3,
  recommendations: [
    {
      rank: 1,
      score: 0.81,
      complete: true,
      members: [
        member("w1", "Walt"),
        member("w2", "Will"),
        member("w3", "Wendy"),
        member("w4", "Willa"),
        member("w5", "Wes"),
        member("w6", "Wade"),
      ].map((m) =>
        locked.includes(m.employee.id)
          ? { ...m, locked: true, role: "LOCKED" as const }
          : m,
      ),
      reasons: [
        {
          code: "TEAM_HISTORY_COVERAGE",
          params: { members: 6, membersWithConnections: 4 },
        },
      ],
    },
    {
      rank: 2,
      score: 0.6,
      complete: true,
      members: [
        member("w1", "Walt"),
        member("w2", "Will"),
        member("w3", "Wendy"),
        member("w4", "Willa"),
        member("w5", "Wes"),
        member("w7", "Wynn"),
      ],
      reasons: [{ code: "TEAM_RECENT_COLLABORATION", params: { recentPairCount: 1 } }],
    },
  ],
});

function renderPanel(
  selectedEmployeeIds: string[] = [],
  onApplyMembers: (ids: string[]) => void = () => undefined,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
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
        <MantineProvider>
          <WorkTeamAiCreationPanel
            selectedEmployeeIds={selectedEmployeeIds}
            onApplyMembers={onApplyMembers}
          />
        </MantineProvider>
      </CompanyContext.Provider>
    </QueryClientProvider>,
  );
}

describe("WorkTeamAiCreationPanel", () => {
  let postBodies: unknown[] = [];
  let getCalls: Array<{
    path: string;
    params: Record<string, unknown>;
    scopeCompanyId: string | undefined;
  }> = [];
  const originalPost = scopedApiClient.post;
  const originalGet = scopedApiClient.get;
  beforeEach(() => {
    setRuntimeCompanyId("company-1");
    postBodies = [];
    getCalls = [];
    scopedApiClient.get = (async (path, config) => {
      const params = (config?.params ?? {}) as Record<string, unknown>;
      getCalls.push({
        path: String(path),
        params,
        scopeCompanyId: config?.scopeCompanyId,
      });

      if (String(path) === "clients") {
        return {
          data: {
            data: [
              {
                id: "client-a",
                name: "Carrefour",
                isActive: true,
              },
            ],
            meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
          },
        };
      }

      if (String(path) === "services") {
        return {
          data: {
            data: [
              {
                id: "service-a",
                name: "Palermo Carrefour",
                address: "Palermo",
                active: true,
                clientId: params.clientId === "client-a" ? "client-a" : null,
              },
            ],
            meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
          },
        };
      }

      throw new Error(`Unexpected GET ${String(path)}`);
    }) as typeof scopedApiClient.get;
    scopedApiClient.post = (async (_url: string, body?: unknown) => {
      postBodies.push(body);
      return { data: { data: teamResponse() } };
    }) as typeof scopedApiClient.post;
  });

  afterEach(() => {
    scopedApiClient.post = originalPost;
    scopedApiClient.get = originalGet;
    clearActiveCompanyId();
    cleanup();
  });

  it("shows suggestion automatically on create", async () => {
    const view = renderPanel();
    await waitFor(() => assert.ok(view.getByText("81% de afinidad")));
    assert.ok(view.getByText(/Sugerencia de IA/i));
    assert.ok(view.getByText(/Walt/i));
    assert.equal(postBodies.length, 1);
  });

  it("sends selected members as lockedEmployeeIds", async () => {
    renderPanel(["w1"]);
    await waitFor(() => assert.ok(postBodies.length >= 1));
    const body = postBodies[0] as { lockedEmployeeIds: string[]; teamSize: number };
    assert.deepEqual(body.lockedEmployeeIds, ["w1"]);
    assert.equal(body.teamSize, 6);
  });

  it("loads the initial dynamic lookups with a bounded, company-scoped page", async () => {
    const view = renderPanel();

    await waitFor(() =>
      assert.ok(
        getCalls.some(
          (call) => call.path === "services" && call.params.limit === 10,
        ),
      ),
    );
    assert.ok(
      getCalls.every((call) => call.scopeCompanyId === "company-1"),
    );
    assert.ok(!getCalls.some((call) => call.path === "services" && call.params.limit === 100));
    assert.ok(getCalls.some((call) => call.path === "clients" && call.params.limit === 10));
    assert.ok(view.getByLabelText("Cliente (opcional)"));
    assert.ok(view.getByLabelText("Sucursal (opcional)"));
  });

  it("applies suggestion to multi-select without creating the group", async () => {
    const user = userEvent.setup({ document: globalThis.document });
    let applied: string[] = [];
    const view = renderPanel([], (ids) => {
      applied = ids;
    });
    await waitFor(() => view.getByText("81% de afinidad"));
    await user.click(view.getByRole("button", { name: /Aplicar sugerencia/i }));
    assert.deepEqual(applied.sort(), ["w1", "w2", "w3", "w4", "w5", "w6"].sort());
  });

  it("navigates alternatives without extra POST", async () => {
    const user = userEvent.setup({ document: globalThis.document });
    const view = renderPanel();
    await waitFor(() => view.getByText("81% de afinidad"));
    assert.equal(postBodies.length, 1);
    await user.click(view.getByRole("button", { name: /Otra opción/i }));
    assert.equal(postBodies.length, 1);
    assert.ok(view.getByText("60% de afinidad"));
    assert.equal(view.queryByText(/Wade/i), null);
  });

  it("hides auto suggestion when selection already fills team size", async () => {
    const view = renderPanel(["w1", "w2", "w3", "w4", "w5", "w6"]);
    await waitFor(() =>
      assert.ok(view.getByText(/El equipo ya tiene el tamaño deseado/i)),
    );
    assert.equal(postBodies.length, 0);
    assert.equal(view.queryByText(/Aplicar sugerencia/i), null);
  });

  it("after apply shows Equipo aplicado and stops refetch", async () => {
    const user = userEvent.setup({ document: globalThis.document });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    function Harness() {
      const [ids, setIds] = React.useState<string[]>([]);
      return (
        <QueryClientProvider client={client}>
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
            <MantineProvider>
              <WorkTeamAiCreationPanel selectedEmployeeIds={ids} onApplyMembers={setIds} />
            </MantineProvider>
          </CompanyContext.Provider>
        </QueryClientProvider>
      );
    }

    const view = render(<Harness />);
    await waitFor(() => view.getByText("81% de afinidad"));
    const postsBeforeApply = postBodies.length;
    await user.click(view.getByRole("button", { name: /Aplicar sugerencia/i }));
    await waitFor(() => assert.ok(view.getByText(/Equipo aplicado/i)));
    assert.equal(postBodies.length, postsBeforeApply);
  });

  it("DIN-604: no hace el GET de conteo de colaboradores activos", async () => {
    const view = renderPanel();
    await waitFor(() => view.getByText("81% de afinidad"));
    assert.equal(postBodies.length, 1);
    assert.equal((postBodies[0] as { teamSize: number }).teamSize, 6);
    assert.equal(getCalls.filter((call) => call.path === "employees").length, 0);
  });

  it("DIN-604: ante 409 con details reintenta una sola vez con min(6, eligibleCount + fixedCount)", async () => {
    scopedApiClient.post = (async (_url: string, body?: unknown) => {
      postBodies.push(body);
      if ((body as { teamSize: number }).teamSize > 5) {
        throw new ApiError("No hay suficientes colaboradores", "INSUFFICIENT_ELIGIBLE_EMPLOYEES", 409, {
          requestedTeamSize: 6,
          fixedCount: 0,
          eligibleCount: 5,
        });
      }
      return { data: { data: teamResponse() } };
    }) as typeof scopedApiClient.post;
    const view = renderPanel();
    await waitFor(() => view.getByText("81% de afinidad"));
    assert.deepEqual(
      postBodies.map((body) => (body as { teamSize: number }).teamSize),
      [6, 5],
    );
    assert.equal(getCalls.filter((call) => call.path === "employees").length, 0);
    assert.equal(view.queryByText(/No hay suficientes colaboradores activos/i), null);
  });

  it("DIN-604: si el reintento vuelve a dar 409 muestra el aviso y no reintenta más", async () => {
    scopedApiClient.post = (async (_url: string, body?: unknown) => {
      postBodies.push(body);
      throw new ApiError("No hay suficientes colaboradores", "INSUFFICIENT_ELIGIBLE_EMPLOYEES", 409, {
        fixedCount: 0,
        eligibleCount: 5,
      });
    }) as typeof scopedApiClient.post;
    const view = renderPanel();
    await waitFor(() =>
      assert.ok(view.getByText(/No hay suficientes colaboradores activos para sugerir un equipo/i)),
    );
    assert.deepEqual(
      postBodies.map((body) => (body as { teamSize: number }).teamSize),
      [6, 5],
    );
    assert.equal(view.queryByRole("button", { name: /Reintentar/i }), null);
  });

  it("DIN-604: 409 con capacidad < 2 o sin details muestra el aviso sin reintentar ni tarjeta de error", async () => {
    for (const details of [{ fixedCount: 0, eligibleCount: 1 }, undefined]) {
      postBodies = [];
      scopedApiClient.post = (async (_url: string, body?: unknown) => {
        postBodies.push(body);
        throw new ApiError(
          "No hay suficientes colaboradores",
          "INSUFFICIENT_ELIGIBLE_EMPLOYEES",
          409,
          details,
        );
      }) as typeof scopedApiClient.post;
      const view = renderPanel();
      await waitFor(() =>
        assert.ok(view.getByText(/No hay suficientes colaboradores activos para sugerir un equipo/i)),
      );
      assert.equal(postBodies.length, 1, JSON.stringify(details));
      assert.equal(view.queryByRole("button", { name: /Reintentar/i }), null);
      cleanup();
    }
  });

  it("keeps showing retry when backend errors", async () => {
    scopedApiClient.post = (async () => {
      throw new ApiError("falló", "UNEXPECTED", 500);
    }) as typeof scopedApiClient.post;
    const view = renderPanel();
    await waitFor(() => assert.ok(view.getByText(/falló/i)));
    assert.ok(view.getByRole("button", { name: /Reintentar/i }));
  });
});
