import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizePublicPromotionRegistrationAttribution } from "./public-promotion-registration-attribution";

describe("sanitizePublicPromotionRegistrationAttribution", () => {
  it("normaliza UTM y descarta campos desconocidos", () => {
    const result = sanitizePublicPromotionRegistrationAttribution({
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "launch",
      foo: "bar",
      cta_origin: "commercial_plan",
      signup_landing_path: "/",
    });
    assert.deepEqual(result, {
      signup_source: "google",
      signup_medium: "cpc",
      signup_campaign: "launch",
      cta_origin: "commercial_plan",
      signup_landing_path: "/",
    });
  });

  it("conserva identificadores de campaña legítimos", () => {
    const result = sanitizePublicPromotionRegistrationAttribution({
      signup_source: "linkedin",
      signup_medium: "cpc",
      signup_campaign: "24587432765",
      signup_content: "li_post_1660751423",
      signup_term: "do_2027-01_search_promo-3m",
      cta_origin: "launch_campaign",
    });
    assert.deepEqual(result, {
      signup_source: "linkedin",
      signup_medium: "cpc",
      signup_campaign: "24587432765",
      signup_content: "li_post_1660751423",
      signup_term: "do_2027-01_search_promo-3m",
      cta_origin: "launch_campaign",
    });
    const dated = sanitizePublicPromotionRegistrationAttribution({
      utm_campaign: "20270201",
      utm_content: "2027-02-01",
      utm_term: "li_ads_913781153",
    });
    assert.deepEqual(dated, {
      signup_campaign: "20270201",
      signup_content: "2027-02-01",
      signup_term: "li_ads_913781153",
    });
    assert.deepEqual(
      sanitizePublicPromotionRegistrationAttribution({
        signup_content: "Gestión de empresas de limpieza",
      }),
      { signup_content: "Gestión de empresas de limpieza" },
    );
  });

  it("descarta teléfonos reales y mantiene el alta sin datos inválidos", () => {
    for (const utm_source of ["+54 9 11 1234-5678", "11 1234-5678"]) {
      assert.equal(sanitizePublicPromotionRegistrationAttribution({ utm_source }), undefined);
    }
  });

  it("ignora claves heredadas y prototipo", () => {
    const polluted = Object.create({ constructor: "evil", toString: "bad" }) as Record<
      string,
      unknown
    >;
    polluted.utm_source = "google";
    polluted.__proto__ = "hack";
    assert.deepEqual(sanitizePublicPromotionRegistrationAttribution(polluted), {
      signup_source: "google",
    });
  });

  it("descarta emails, JWT, URLs y rutas privadas", () => {
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_source: "ana@example.com",
        signup_referrer_domain: "https://evil.test/path",
        cta_origin: "unknown_origin",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({ utm_source: "ana@localhost" }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_source: "user%40test.com",
        utm_campaign: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_campaign: "promo_eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_content: "550e8400-e29b-41d4-a716-446655440000",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_term: "a1b2c3d4e5f6789012345678901234abcd",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "//evil.test",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "/registro/promocion",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "/app/verificar-correo",
      }),
      undefined,
    );
    assert.deepEqual(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "/blog/mi-articulo",
        utm_source: "google",
      }),
      { signup_landing_path: "/blog/mi-articulo", signup_source: "google" },
    );
    assert.equal(sanitizePublicPromotionRegistrationAttribution("text"), undefined);
    assert.equal(sanitizePublicPromotionRegistrationAttribution([]), undefined);
  });

  it("acepta rutas públicas del sitemap y secciones de marketing del website", () => {
    const sitemapAndMarketingPaths = [
      "/",
      "/software-empresas-limpieza",
      "/privacidad",
      "/preguntas-frecuentes",
      "/blog",
      "/blog/",
      "/blog/guia-de-asistencia",
      "/recursos",
      "/recursos/",
      "/recursos/beneficios-de-digitalizar-la-gestion-operativa",
      "/soluciones",
      "/soluciones/control-de-asistencia",
      "/soluciones/control-de-asistencia-por-whatsapp",
      "/soluciones/validacion-de-asistencia-con-geolocalizacion",
      "/soluciones/reportes-de-presentismo",
      "/soluciones/gestion-de-ausencias-y-reemplazos",
      "/soluciones/supervision-de-operaciones",
      "/soluciones/planificacion-de-turnos-y-servicios",
      "/soluciones/alertas-de-incidencias-operativas",
      "/soluciones/asignacion-de-personal",
    ];
    for (const signup_landing_path of sitemapAndMarketingPaths) {
      const result = sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path,
        utm_source: "google",
      });
      const normalized =
        signup_landing_path.length > 1 && signup_landing_path.endsWith("/")
          ? signup_landing_path.slice(0, -1)
          : signup_landing_path;
      assert.deepEqual(result, { signup_landing_path: normalized, signup_source: "google" });
    }
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "/ruta/../privacidad",
      }),
      undefined,
    );
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        signup_landing_path: "/blog/foo%40evil",
      }),
      undefined,
    );
  });
});