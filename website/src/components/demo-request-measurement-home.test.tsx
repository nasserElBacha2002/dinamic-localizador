import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { it } from "node:test";
import React from "react";
import { resetMarketingEventsForTests } from "../analytics/marketing-events";
import { DemoRequestForm } from "./DemoRequestForm";

async function submitDemoForm(industry: "limpieza" | "seguridad_privada", path: string) {
  const { cleanup, fireEvent, render, waitFor } = await import("@testing-library/react");
  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "https://api.test.local/api";
  window.history.replaceState(null, "", path);
  resetMarketingEventsForTests();
  const events: unknown[][] = [];
  window.gtag = (...args) => {
    events.push(args);
  };
  const demoRequests = () => events.filter(([command, event]) => command === "event" && event === "demo_request");

  const requests: RequestInit[] = [];
  const fetchMock = async (_url: string, init?: RequestInit) => {
    requests.push(init ?? {});
    return Response.json({ data: { delivered: true, outcome: "delivered", message: "Recibimos tu solicitud" } });
  };
  const restoreFetch = (globalThis.fetch as typeof fetch).bind(globalThis);
  globalThis.fetch = fetchMock as typeof fetch;

  const page = render(<DemoRequestForm defaultIndustry={industry} />);
  fireEvent.change(page.getByLabelText(/Nombre y apellido/), { target: { value: "Ana Pérez" } });
  fireEvent.change(page.getByLabelText(/Empresa/), { target: { value: "Empresa de prueba" } });
  fireEvent.change(page.getByLabelText(/Email laboral/), { target: { value: "ana@example.test" } });
  fireEvent.change(page.getByLabelText(/Cantidad de empleados/), { target: { value: "1-25" } });
  const form = page.container.querySelector("form")!;
  fireEvent.submit(form);
  await page.findByText(/Recibimos tu solicitud/);

  return {
    cleanup: () => {
      cleanup();
      delete env.__VITE_API_URL__;
      globalThis.fetch = restoreFetch;
      resetMarketingEventsForTests();
    },
    demoRequests,
    requests,
    form,
    page,
    fireEvent,
    waitFor,
  };
}

for (const { industry, path } of [
  { industry: "limpieza" as const, path: "/" },
  { industry: "seguridad_privada" as const, path: "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/" },
]) {
  it(`home/landing ${path}: éxito produce exactamente un demo_request`, async (t) => {
    const ctx = await submitDemoForm(industry, path);
    t.after(ctx.cleanup);
    await ctx.waitFor(() => assert.equal(ctx.demoRequests().length, 1));
    assert.equal(ctx.requests.length, 1);
  });

  it(`home/landing ${path}: error del API no mide demo_request`, async (t) => {
    const { cleanup, fireEvent, render } = await import("@testing-library/react");
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.history.replaceState(null, "", path);
    resetMarketingEventsForTests();
    const events: unknown[][] = [];
    window.gtag = (...args) => {
      events.push(args);
    };
    globalThis.fetch = (async () =>
      Response.json({ error: { message: "falló" } }, { status: 503 })) as typeof fetch;
    t.after(() => {
      cleanup();
      delete env.__VITE_API_URL__;
      resetMarketingEventsForTests();
    });
    const page = render(<DemoRequestForm defaultIndustry={industry} />);
    fireEvent.change(page.getByLabelText(/Nombre y apellido/), { target: { value: "Ana Pérez" } });
    fireEvent.change(page.getByLabelText(/Empresa/), { target: { value: "Empresa de prueba" } });
    fireEvent.change(page.getByLabelText(/Email laboral/), { target: { value: "ana@example.test" } });
    fireEvent.change(page.getByLabelText(/Cantidad de empleados/), { target: { value: "1-25" } });
    fireEvent.submit(page.container.querySelector("form")!);
    await page.findByText(/falló/);
    assert.equal(events.filter(([, event]) => event === "demo_request").length, 0);
  });

  it(`home/landing ${path}: spam_rejected no mide demo_request`, async (t) => {
    const { cleanup, fireEvent, render } = await import("@testing-library/react");
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.history.replaceState(null, "", path);
    resetMarketingEventsForTests();
    const events: unknown[][] = [];
    window.gtag = (...args) => {
      events.push(args);
    };
    globalThis.fetch = (async () =>
      Response.json({
        data: { delivered: false, outcome: "spam_rejected", message: "Recibimos tu solicitud" },
      })) as typeof fetch;
    t.after(() => {
      cleanup();
      delete env.__VITE_API_URL__;
      resetMarketingEventsForTests();
    });
    const page = render(<DemoRequestForm defaultIndustry={industry} />);
    fireEvent.change(page.getByLabelText(/Nombre y apellido/), { target: { value: "Ana Pérez" } });
    fireEvent.change(page.getByLabelText(/Empresa/), { target: { value: "Empresa de prueba" } });
    fireEvent.change(page.getByLabelText(/Email laboral/), { target: { value: "ana@example.test" } });
    fireEvent.change(page.getByLabelText(/Cantidad de empleados/), { target: { value: "1-25" } });
    fireEvent.submit(page.container.querySelector("form")!);
    await page.findByText(/Recibimos tu solicitud/);
    assert.equal(events.filter(([, event]) => event === "demo_request").length, 0);
  });

  it(`home/landing ${path}: doble envío produce un solo POST y un solo demo_request`, async (t) => {
    const { cleanup, fireEvent, render, waitFor } = await import("@testing-library/react");
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.history.replaceState(null, "", path);
    resetMarketingEventsForTests();
    const events: unknown[][] = [];
    window.gtag = (...args) => {
      events.push(args);
    };
    const requests: RequestInit[] = [];
    globalThis.fetch = (async (_url, init) => {
      requests.push(init ?? {});
      return Response.json({ data: { delivered: true, outcome: "delivered", message: "Recibimos tu solicitud" } });
    }) as typeof fetch;
    t.after(() => {
      cleanup();
      delete env.__VITE_API_URL__;
      resetMarketingEventsForTests();
    });
    const page = render(<DemoRequestForm defaultIndustry={industry} />);
    fireEvent.change(page.getByLabelText(/Nombre y apellido/), { target: { value: "Ana Pérez" } });
    fireEvent.change(page.getByLabelText(/Empresa/), { target: { value: "Empresa de prueba" } });
    fireEvent.change(page.getByLabelText(/Email laboral/), { target: { value: "ana@example.test" } });
    fireEvent.change(page.getByLabelText(/Cantidad de empleados/), { target: { value: "1-25" } });
    const form = page.container.querySelector("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await page.findByText(/Recibimos tu solicitud/);
    await waitFor(() => assert.equal(requests.length, 1));
    await waitFor(() =>
      assert.equal(events.filter(([, event]) => event === "demo_request").length, 1),
    );
  });
}