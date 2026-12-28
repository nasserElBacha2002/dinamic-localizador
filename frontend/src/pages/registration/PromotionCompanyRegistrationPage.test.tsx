import { setupDomEnvironment } from "../../test/setup-dom";
import { installLayoutPolyfills } from "../../test/layout-polyfills";
import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";

setupDomEnvironment();
installLayoutPolyfills();

let testing: typeof import("@testing-library/react");
let renderPage: typeof import("../../test/render-page").renderPage;
let Page: typeof import("./PromotionCompanyRegistrationPage").PromotionCompanyRegistrationPage;
let apiClient: typeof import("../../api/client").apiClient;

before(async () => {
  testing = await import("@testing-library/react");
  ({ renderPage } = await import("../../test/render-page"));
  ({ PromotionCompanyRegistrationPage: Page } = await import("./PromotionCompanyRegistrationPage"));
  ({ apiClient } = await import("../../api/client"));
});

afterEach(() => testing.cleanup());

describe("Adhesión promocional", () => {
  it("formatea precio ARS con símbolo y copy sin FX", async (t) => {
    const promotionCode = "ARGENTINA_LAUNCH_2027";
    t.mock.method(apiClient, "get", async () => ({
      data: {
        data: {
          planDisplayName: "Plan Lanzamiento",
          amount: "500000",
          currency: "ARS",
          seatMax: null,
          promotion: {
            promotionCode,
            displayName: "Lanzamiento Argentina 2027",
            settlementNote: "Pago de un importe fijo en pesos argentinos por transferencia bancaria.",
            stages: [
              { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Prueba" },
              { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Bonificado" },
              { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos con compromiso" },
            ],
          },
        },
      },
    }));

    const view = renderPage(<Page />, { route: `/registro/promocion?promotionCode=${promotionCode}` });
    await view.findByRole("button", { name: "Continuar solicitud" });
    assert.ok(view.getByText(/\$[\s\u00a0]*500\.?000\/mes/));
    assert.ok(view.getByText("Pago de un importe fijo en pesos argentinos por transferencia bancaria."));
    assert.doesNotMatch(view.container.textContent ?? "", /cotización FX|cotización FX vigente/i);
  });

  for (const seatMax of [100, null, "unavailable"] as const) {
    const available = seatMax !== "unavailable";
    it(`usa la tarjeta centrada con alcance ${seatMax}`, async (t) => {
      const promotionCode = "ARGENTINA_LAUNCH_2027";
      t.mock.method(apiClient, "get", async (_url: string, config: { params: { promotionCode: string } }) => {
        assert.equal(config.params.promotionCode, promotionCode);
        if (!available) throw new Error("Unavailable");
        return {
          data: {
            data: {
              planDisplayName: "Plan Lanzamiento",
              amount: "300",
              currency: "USD",
              seatMax,
              promotion: {
                promotionCode,
                displayName: "Lanzamiento Argentina 2027",
                description: "Borrador de referencia",
                settlementNote:
                  "Precio de referencia en USD; los períodos pagos se liquidan en ARS con el mecanismo FX del producto. Pago por transferencia bancaria.",
                stages: [
                  { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Resumen interno de prueba" },
                  { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Resumen interno de bonificación" },
                  { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "Resumen interno de compromiso" },
                ],
              },
            },
          },
        };
      });

      const view = renderPage(<Page />, { route: `/registro/promocion?promotionCode=${promotionCode}` });
      const centered = view.getByTestId("registration-centered-layout");
      const card = view.getByTestId("registration-form-card");
      assert.ok(centered.contains(card));
      assert.ok(centered.querySelector("img"));
      assert.equal(view.getByRole("link", { name: "Iniciá sesión" }).getAttribute("href"), "/login");
      assert.equal(view.getByRole("link", { name: "Ver planes disponibles" }).getAttribute("href"), "/registro");

      if (available) {
        const next = await view.findByRole("button", { name: "Continuar solicitud" });
        assert.ok(card.contains(next));
        assert.ok(view.getByText(/3 meses gratis/i));
        assert.ok(view.getByText("Revisá las condiciones de la promoción antes de continuar con el registro."));
        assert.equal(view.getByText(promotionCode).parentElement?.parentElement, view.getByText("REGISTRO · ADHESIÓN PROMOCIONAL").parentElement);
        assert.ok(view.getByRole("heading", { name: "Plan Lanzamiento" }));
        assert.ok(view.getByText("Lanzamiento Argentina 2027"));
        const timeline = view.getByRole("list", { name: "Etapas de la promoción" });
        assert.deepEqual([...timeline.children].map((row) => row.firstElementChild?.textContent), ["1", "2", "3"]);
        assert.ok(view.getByText("Mes 1"));
        assert.ok(view.getByText("Prueba gratis sin compromiso"));
        assert.ok(view.getByText("Meses 2 y 3"));
        assert.ok(view.getByText("100 % bonificados al continuar"));
        assert.ok(view.getByText("Gratis si aceptás el compromiso comercial de 12 meses pagos."));
        assert.ok(view.getByText("Después · 12 meses pagos"));
        assert.ok(view.getByText(/USD\s*300\/mes/));
        assert.ok(
          view.getByText(
            "Precio de referencia en USD; los períodos pagos se liquidan en ARS con el mecanismo FX del producto. Pago por transferencia bancaria.",
          ),
        );
        assert.ok(view.getByText(seatMax === null ? "Sin límite de colaboradores ni ubicaciones" : "Hasta 100 colaboradores"));
        assert.ok(view.getByText("Todas las funcionalidades y soporte incluidos"));
        assert.ok(view.getByText("En el paso siguiente completás los datos de tu empresa. Antes de confirmar vas a ver y aceptar las condiciones de la promoción."));
        assert.doesNotMatch(card.textContent ?? "", /Borrador de referencia|Resumen interno|US\$/);
        testing.fireEvent.click(next);
        assert.ok(view.getByLabelText(/Nombre de la empresa/));
      } else {
        const trial = await view.findByRole("link", { name: "Ver prueba gratuita estándar" });
        assert.ok(card.contains(trial));
        assert.equal(trial.getAttribute("href"), "/registro/prueba-gratis");
        assert.equal(view.queryByRole("button", { name: "Continuar solicitud" }), null);
      }
    });
  }
});
