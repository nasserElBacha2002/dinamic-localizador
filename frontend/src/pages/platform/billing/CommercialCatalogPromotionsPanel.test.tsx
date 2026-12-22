import assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";
import { setupDomEnvironment } from "../../../test/setup-dom";
import type {
  BillingCommercialPromotionDetails,
  CreatePromotionInput,
} from "../../../types/billing-commercial-promotion";

setupDomEnvironment();
if (!document.fonts) Object.defineProperty(document, "fonts", { value: new EventTarget() });

const { cleanup, fireEvent, waitFor, within } = await import("@testing-library/react");
const { renderPage } = await import("../../../test/render-page");
const { notifications } = await import("@mantine/notifications");

const catalogPlanId = "ABCDEF01-ABCD-4ABC-8ABC-ABCDEF012345";
const draft: BillingCommercialPromotionDetails = {
  id: "draft-1",
  promotionCode: "PROMO-1",
  displayName: "Promo de prueba",
  description: null,
  status: "DRAFT",
  adhesionOpensAt: "2027-01-01T02:30:15.123Z",
  adhesionClosesAt: "2027-02-01T15:45:00.000Z",
  billingPlanId: catalogPlanId.toLowerCase(),
  referenceCurrency: "USD",
  referenceMonthlyAmount: "300",
  termsVersion: "v1",
  cancellationPolicyJson: null,
  publicWebsiteEnabled: false,
  createdByUserId: "admin",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  stages: [{ stageOrder: 1, stageKind: "PAID_COMMITMENT", periodCount: 12, contractualCommitment: true }],
};

let row = draft;
const mutate = () => ({ isPending: false, mutateAsync: async () => undefined });
const updateDraft = mock.fn<
  (input: { promotionId: string; body: Omit<CreatePromotionInput, "promotionCode"> }) => Promise<void>
>(async () => undefined);
const publish = mock.fn<(id: string) => Promise<void>>(async () => undefined);

mock.module(new URL("../../../hooks/useBillingCommercialCatalog.ts", import.meta.url).href, {
  namedExports: {
    useCommercialCatalog: () => ({
      data: [{ id: catalogPlanId, displayName: "Plan comercial", planCode: "PLAN-1" }],
    }),
  },
});

mock.module(new URL("../../../hooks/useBillingCommercialPromotion.ts", import.meta.url).href, {
  namedExports: {
    useCommercialPromotionDetail: () => ({ isPending: true }),
    useCommercialPromotions: () => ({ data: { items: [row], total: 1 } }),
    useCreateCommercialPromotion: mutate,
    useArchiveCommercialPromotion: mutate,
    useExpireCommercialPromotion: mutate,
    usePauseCommercialPromotion: mutate,
    usePublishCommercialPromotion: () => ({ ...mutate(), mutateAsync: publish }),
    useResumeCommercialPromotion: mutate,
    useSetCommercialPromotionPublicWebsite: mutate,
    useUpdateCommercialPromotionDraft: () => ({ ...mutate(), mutateAsync: updateDraft }),
  },
});

const { CommercialCatalogPromotionsPanel } = await import("./CommercialCatalogPromotionsPanel");

afterEach(() => {
  cleanup();
  mock.restoreAll();
  updateDraft.mock.resetCalls();
  publish.mock.resetCalls();
  row = draft;
});

const policyCases = [
  { policy: { kind: "FIXED_MONTHS", months: 7 }, label: "Meses fijos", field: "Meses de penalidad", value: "7" },
  {
    policy: { kind: "PERCENT_REMAINING", percent: "27.500000" },
    label: "Porcentaje restante",
    field: "Porcentaje del saldo",
    value: "27.500000",
  },
];

for (const { policy, label, field, value } of policyCases) {
  it(`conserva ${label}, el plan y los instantes de adhesión al guardar sin cambios`, async () => {
    const previousTZ = process.env.TZ;
    process.env.TZ = "America/Argentina/Buenos_Aires";
    try {
      row = { ...draft, cancellationPolicyJson: JSON.stringify(policy) };
      const view = renderPage(<CommercialCatalogPromotionsPanel />);
      fireEvent.click(view.getByRole("button", { name: "Editar" }));
      const editor = within(await view.findByRole("dialog", { name: "Editar borrador" }));
      assert.equal(editor.getByLabelText<HTMLInputElement>("Política de cancelación").value, label);
      assert.equal(editor.getByLabelText<HTMLInputElement>(field).value, value);
      assert.equal(editor.getByLabelText<HTMLInputElement>("Plan asociado").value, "Plan comercial (PLAN-1)");
      assert.equal(editor.getByLabelText<HTMLInputElement>("Adhesión desde").value, "2026-12-31T23:30");
      assert.equal(editor.getByLabelText<HTMLInputElement>("Adhesión hasta").value, "2027-02-01T12:45");

      fireEvent.click(editor.getByRole("button", { name: "Guardar borrador" }));
      await waitFor(() => assert.equal(updateDraft.mock.callCount(), 1));
      const [{ promotionId, body }] = updateDraft.mock.calls[0].arguments;
      assert.equal(promotionId, draft.id);
      assert.equal(body.billingPlanId, catalogPlanId);
      assert.equal(body.adhesionOpensAt, draft.adhesionOpensAt);
      assert.equal(body.adhesionClosesAt, draft.adhesionClosesAt);
      assert.deepEqual(body.cancellationPolicy, policy);
    } finally {
      if (previousTZ === undefined) delete process.env.TZ;
      else process.env.TZ = previousTZ;
    }
  });
}

it("avisa y evita publicar un borrador sin política de cancelación", () => {
  const notify = mock.method(notifications, "show");
  const view = renderPage(<CommercialCatalogPromotionsPanel />);
  fireEvent.click(view.getByRole("button", { name: "Publicar" }));
  assert.equal(publish.mock.callCount(), 0);
  assert.match(notify.mock.calls[0].arguments[0].message as string, /Definí la política de cancelación/);
});

it("permite publicar un borrador con política sin penalidad", async () => {
  row = { ...draft, cancellationPolicyJson: '{"kind":"NONE"}' };
  const view = renderPage(<CommercialCatalogPromotionsPanel />);
  fireEvent.click(view.getByRole("button", { name: "Publicar" }));
  await waitFor(() => assert.deepEqual(publish.mock.calls[0]?.arguments, [draft.id]));
});
