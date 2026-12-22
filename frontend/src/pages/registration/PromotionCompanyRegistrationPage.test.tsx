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
  for (const available of [true, false]) {
    it(`usa la tarjeta centrada con promoción ${available ? "disponible" : "no disponible"}`, async (t) => {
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
              seatMax: 100,
              promotion: {
                promotionCode,
                displayName: "Lanzamiento Argentina 2027",
                description: "Borrador de referencia",
                stages: [
                  { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Prueba sin compromiso" },
                  { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Meses bonificados" },
                  { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos" },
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
        assert.equal(card.querySelector("ol")?.children.length, 3);
        assert.ok(view.getByText("Hasta 100 colaboradores"));
        assert.doesNotMatch(card.textContent ?? "", /Borrador de referencia/);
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
