import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { it } from "node:test";
import React from "react";
import { captureInitialCampaign } from "../analytics/campaign-attribution";
import { resetMarketingEventsForTests } from "../analytics/marketing-events";
import { DemoRequestForm } from "./DemoRequestForm";

const campaigns = {
  gclid: "GCLID-123",
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "demo",
  utm_term: "equipos en terreno",
  utm_content: "variante",
  utm_id: "camp-1",
};
const query = new URLSearchParams(campaigns);

for (const { industry, path, firstTouch, landingQuery, expectedAttribution, scenario } of [
  { industry: "limpieza", path: "/software-empresas-limpieza/", firstTouch: false, scenario: "campaña en la URL", landingQuery: `?${query}`, expectedAttribution: campaigns },
  { industry: "seguridad_privada", path: "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/", firstTouch: true, scenario: "campaña en sesión", landingQuery: "", expectedAttribution: campaigns },
  { industry: "seguridad_privada", path: "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/", firstTouch: true, scenario: "UTM interno después de campaña paga", landingQuery: "?utm_source=interno", expectedAttribution: campaigns },
  { industry: "limpieza", path: "/software-empresas-limpieza/", firstTouch: false, scenario: "sin campaña", landingQuery: "", expectedAttribution: undefined },
] as const) {
  it(`envía industria y atribución para ${industry} (${scenario}) y mide solo una entrega exitosa`, async (t) => {
    const { cleanup, fireEvent, render, waitFor } = await import("@testing-library/react");
    const env = globalThis as { __VITE_API_URL__?: string };
    const originalUrl = window.location.href;
    const originalGtag = window.gtag;
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.sessionStorage.clear();
    resetMarketingEventsForTests();
    t.after(() => {
      cleanup();
      delete env.__VITE_API_URL__;
      window.sessionStorage.clear();
      window.history.replaceState(null, "", originalUrl);
      window.gtag = originalGtag;
      resetMarketingEventsForTests();
    });

    window.history.replaceState(null, "", firstTouch ? `/?${query}` : `${path}${landingQuery}`);
    if (firstTouch) {
      captureInitialCampaign();
      window.history.replaceState(null, "", `${path}${landingQuery}`);
    }

    const events: unknown[][] = [];
    window.gtag = (...args) => { events.push(args); };
    const demoRequests = () => events.filter(([command, event]) => command === "event" && event === "demo_request");

    const requests: Record<string, unknown>[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
      assert.equal(url, "https://api.test.local/api/marketing/demo-requests");
      requests.push(JSON.parse(String(init?.body)));
      if (requests.length === 1) {
        return Response.json({ error: { message: "Reintentá el envío" } }, { status: 503 });
      }
      return Response.json({ data: { delivered: true, outcome: "delivered", message: "Recibimos tu solicitud" } });
    });

    const page = render(<DemoRequestForm defaultIndustry={industry} />);
    assert.equal((page.getByLabelText("Industria") as HTMLSelectElement).value, industry);
    fireEvent.change(page.getByLabelText(/Nombre y apellido/), { target: { value: "Ana Pérez" } });
    fireEvent.change(page.getByLabelText(/Empresa/), { target: { value: "Empresa de prueba" } });
    fireEvent.change(page.getByLabelText(/Email laboral/), { target: { value: "ana@example.test" } });
    fireEvent.change(page.getByLabelText(/Cantidad de empleados/), { target: { value: "1-25" } });

    assert.equal(page.queryByLabelText(/Servicios\s*\/\s*ubicaciones/i), null);
    const phone = page.getByLabelText(/Teléfono\s*\/\s*WhatsApp/i);
    fireEvent.change(phone, { target: { value: "+54 11 5555 1234" } });

    const form = page.container.querySelector("form")!;
    fireEvent.submit(form);
    await page.findByText("Reintentá el envío");
    assert.equal(demoRequests().length, 0);

    fireEvent.submit(form);
    fireEvent.submit(form);
    await page.findByText(/Recibimos tu solicitud/);
    assert.equal(requests.length, 2);
    for (const body of requests) {
      assert.equal(body.industry, industry);
      assert.equal(body.phone, "+54 11 5555 1234");
      assert.equal(Object.hasOwn(body, "serviceLocations"), false);
      assert.deepEqual(body.attribution, expectedAttribution);
      assert.equal("attribution" in body, expectedAttribution !== undefined);
    }
    await waitFor(() => assert.deepEqual(demoRequests(), [
      ["event", "demo_request", { page_path: path, cta_origin: "form", employee_range: "1-25" }],
    ]));
  });
}
