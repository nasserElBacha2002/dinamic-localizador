import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";

import { after, afterEach, before, describe, it } from "node:test";
import React from "react";
import { installMobileMatchMedia } from "../test/match-media-mobile";
import { FAQ_SCHEMA_ID, LANDING_FAQ, LANDING_FAQ_IDS, buildFaqJsonLd } from "../content/landing-editorial";
import { HERO_CONTENT, LANDING_SEO, PRODUCT_VIDEO } from "../content/landing-content";

let cleanup: typeof import("@testing-library/react").cleanup;
let fireEvent: typeof import("@testing-library/react").fireEvent;
let waitFor: typeof import("@testing-library/react").waitFor;
let renderPage: typeof import("../test/render-page").renderPage;
let LandingPage: React.ComponentType;

before(async () => {
  ({ cleanup, fireEvent, waitFor } = await import("@testing-library/react"));
  ({ renderPage } = await import("../test/render-page"));
  ({ LandingPage } = await import("./LandingPage"));
});

afterEach(() => {
  cleanup();
});

it("mide los clics de la home y el envío de demo sin datos personales", async (t) => {
  const { resetMarketingEventsForTests } = await import("../analytics/marketing-events");
  resetMarketingEventsForTests();
  t.after(resetMarketingEventsForTests);
  const events: unknown[][] = [];
  const originalGtag = window.gtag;
  window.gtag = (...args) => { events.push(args); };
  t.after(() => { window.gtag = originalGtag; });

  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "http://api.test.local/api";
  t.after(() => { delete env.__VITE_API_URL__; });

  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/trial-registration")) {
      return Response.json({ data: { enabled: true, available: true } });
    }
    if (url.endsWith("/demo-requests")) {
      return Response.json({ data: { delivered: true, outcome: "delivered", message: "Recibimos tu solicitud" } });
    }
    assert.ok(url.endsWith("/catalog"), url);
    return Response.json({ data: { plans: [{
      planId: "test-custom",
      planKind: "CUSTOM",
      displayName: "Plan a medida",
      marketingFeatures: [],
      tiers: [],
    }, {
      planId: "test-trial",
      offerKind: "TRIAL",
      planKind: "STANDARD",
      displayName: "Prueba 15 días",
      marketingBadge: "Prueba 15 días",
      marketingDrive: "Probá gratis 15 días",
      marketingFeatures: [],
      trialLimits: {
        durationDays: 15,
        seatMax: 12,
        locationMax: 4,
        whatsappDailyTurns: 15,
        whatsappWeeklyTurns: 45,
        whatsappDailyOutbounds: 25,
        whatsappWeeklyOutbounds: 75,
        registrationAvailable: true,
      },
      tiers: [],
    }] } });
  });

  const { container, findByTestId, getByLabelText, getByRole } = renderPage(<LandingPage />);
  const click = (selector: string) => {
    const link = container.querySelector(selector);
    assert.ok(link, selector);
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(link);
  };
  await findByTestId("trial-registration-cta");
  assert.equal(container.querySelector("#preguntas-frecuentes-home"), null);
  assert.equal(
    container.querySelector("[data-testid='home-setup-fact']")?.textContent,
    "En menos de una semana lo ponés en marcha",
  );
  const trialCard = container.querySelector("[data-offer-kind='TRIAL']");
  assert.ok(trialCard);
  const trialIncludesTitle = [...trialCard.querySelectorAll("p")].find((node) => node.textContent?.trim() === "Incluye");
  assert.ok(trialIncludesTitle);
  const trialIncludesList = trialIncludesTitle.nextElementSibling;
  assert.equal(trialIncludesList?.tagName, "UL");
  const trialIncludeItems = [...trialIncludesList!.querySelectorAll("li")].map((node) => node.textContent?.trim());
  assert.deepEqual(trialIncludeItems, [
    "15 días de prueba gratis",
    "Hasta 12 colaboradores",
    "Hasta 4 ubicaciones operativas",
    "Hasta 15 conversaciones de WhatsApp por día (45 por semana)",
    "Hasta 25 mensajes de WhatsApp enviados por día (75 por semana)",
  ]);

  const assertEvent = (name: string, cta_origin?: string) => {
    assert.deepEqual(events.at(-1), ["event", name, cta_origin ? { page_path: "/", cta_origin } : { page_path: "/" }]);
  };
  assertEvent("landing_view");
  for (const [selector, origin] of [
    ["header a[href='#solicitar-demo']", "header"],
    ["section[aria-labelledby='hero-title'] a[href='#solicitar-demo']", "hero"],
    [".marketing-root > footer a[href='#solicitar-demo']", "footer"],
    ["[data-testid='cta-post-video'] a[href='#solicitar-demo']", "post_video"],
    ["[data-testid='cta-post-situations'] a[href='#solicitar-demo']", "situations"],
    ["[data-plan-kind='CUSTOM'] a[href='#solicitar-demo']", "commercial_custom_plan"],
  ]) {
    click(selector);
    assertEvent("cta_demo_click", origin);
  }
  click("section[aria-labelledby='hero-title'] a[href='#como-funciona']");
  assertEvent("cta_how_it_works_click", "hero");
  click("[data-testid='cta-post-situations'] a[href='#como-funciona']");
  assertEvent("cta_how_it_works_click", "situations");
  fireEvent.click(getByRole("button", { name: "Menú de navegación" }));
  const menuId = getByRole("button", { name: "Menú de navegación" }).getAttribute("aria-controls");
  assert.ok(menuId);
  click(`nav[id="${menuId}"] a[href='#solicitar-demo']`);
  assertEvent("cta_demo_click", "header");
  click("[data-plan-kind='CUSTOM'] a[href='#solicitar-demo']");
  const heroTrial = container.querySelector("[data-testid='hero-trial-cta']");
  assert.equal(heroTrial?.tagName, "P");
  assert.equal(heroTrial?.textContent?.trim(), HERO_CONTENT.trialNote);
  assert.equal(heroTrial?.querySelector("a, button"), null);
  click("[data-testid='trial-registration-cta']");
  assertEvent("cta_trial_click", "commercial");

  const { trackWhatsAppContactClick } = await import("../analytics/marketing-events");
  document.addEventListener("click", trackWhatsAppContactClick);
  t.after(() => document.removeEventListener("click", trackWhatsAppContactClick));

  const whatsAppUrl = "https://wa.me/541139526563";
  const whatsAppLinks = container.querySelectorAll(`a[href='${whatsAppUrl}']`);
  assert.equal(whatsAppLinks.length, 3);
  for (const [scope, origin] of [
    ["section[aria-labelledby='hero-title']", "hero"],
    ["#solicitar-demo", "contact"],
    [".marketing-root > footer", "footer"],
  ]) {
    const selector = `${scope} a[href='${whatsAppUrl}']`;
    const link = container.querySelector(selector);
    assert.ok(link);
    assert.equal(link.getAttribute("target"), "_blank");
    assert.equal(link.getAttribute("rel"), "noopener noreferrer");
    if (origin === "hero") {
      assert.equal(link.getAttribute("aria-label"), "WhatsApp +54 11 3952-6563");
      assert.match(link.textContent ?? "", /WhatsApp/);
      assert.match(link.textContent ?? "", /\+54 11 3952-6563/);
    } else if (origin === "contact") {
      assert.equal(link.getAttribute("aria-label"), "Escribir por WhatsApp +54 11 3952-6563");
      assert.match(link.textContent ?? "", /Escribir por WhatsApp/);
      assert.match(link.textContent ?? "", /\+54 11 3952-6563/);
    } else {
      assert.equal(link.textContent?.trim(), "WhatsApp +54 11 3952-6563");
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const beforeClick = events.length;
      click(selector);
      assert.deepEqual(events.slice(beforeClick), [[
        "event", "whatsapp_click", { page_path: "/", cta_origin: origin },
      ]]);
    }
  }
  assert.doesNotMatch(container.innerHTML, /4426[\s-]*3813/);

  const name = getByLabelText(/Nombre y apellido/);
  fireEvent.focus(name);
  assertEvent("demo_form_start");
  fireEvent.change(name, { target: { value: "Prueba Local" } });
  fireEvent.change(getByLabelText(/^Empresa/), { target: { value: "Empresa de prueba" } });
  fireEvent.change(getByLabelText(/Email/), { target: { value: "prueba@example.test" } });
  fireEvent.change(getByRole("combobox"), { target: { value: "1-25" } });
  fireEvent.submit(container.querySelector("#solicitar-demo-form")!);
  await waitFor(() => {
    assert.deepEqual(events.at(-1), ["event", "demo_request", {
      page_path: "/", cta_origin: "commercial_custom_plan", employee_range: "1-25",
    }]);
  });
});

describe("LandingPage", () => {
  it("renderiza hero, CTA de demo y secciones clave", () => {
    const { getByRole, getAllByRole, container } = renderPage(<LandingPage />);

    assert.ok(getByRole("heading", { level: 1, name: HERO_CONTENT.title }));
    assert.equal(container.querySelectorAll("h1").length, 1);
    assert.ok(getAllByRole("link", { name: /Solicitá una demo/i }).length >= 1);
    assert.ok(getByRole("heading", { level: 2, name: /PLANIFICÁ\s+DETECTÁ\s+RESOLVÉ/i }));
    assert.equal(getByRole("link", { name: LANDING_FAQ.sectionTitle }).getAttribute("href"), "/preguntas-frecuentes/");
    assert.equal(container.querySelector("[data-faq-id]"), null);
  });

  it("hero expone H1, subtítulo y CTAs hacia demo y video", () => {
    const { getByRole, getByText, queryByText, container } = renderPage(<LandingPage />);
    const heroTitle = getByRole("heading", { level: 1, name: HERO_CONTENT.title });
    const heroCopy = heroTitle.parentElement;
    assert.ok(heroCopy);
    assert.ok(getByText(HERO_CONTENT.lead));
    assert.ok(HERO_CONTENT.lead.split(/\s+/).length <= 20);
    assert.equal(queryByText(/Mirá Dinamic en acción/i), null);
    const copyText = heroCopy.textContent ?? "";
    assert.equal(/PLANIFICÁ\s*·\s*DETECTÁ\s*·\s*RESOLVÉ/i.test(copyText), false);

    const demoCta = heroCopy.querySelector('a[href="#solicitar-demo"]');
    assert.ok(demoCta);
    assert.equal(demoCta?.textContent, HERO_CONTENT.ctaPrimary.label);

    const videoCta = heroCopy.querySelector('a[href="#como-funciona"]');
    assert.ok(videoCta);
    assert.equal(videoCta?.textContent, HERO_CONTENT.ctaSecondary.label);
    assert.equal(queryByText(/sin tarjeta de cr[eé]dito/i), null);
    assert.equal(container.querySelector("[data-testid='hero-trial-note']"), null);

    assert.equal(container.querySelector("#como-funciona")?.tagName.toLowerCase(), "section");
  });

  it("aplica SEO title y meta description de home en runtime", async () => {
    renderPage(<LandingPage />);
    await waitFor(() => {
      assert.equal(document.title, LANDING_SEO.title);
      const description = document.querySelector('meta[name="description"]');
      assert.ok(description);
      assert.equal(description.getAttribute("content"), LANDING_SEO.description);
    });
  });

  it("enlaza Ingresar hacia /login (mismo dominio)", () => {
    const { getAllByRole } = renderPage(<LandingPage />);
    const logins = getAllByRole("link", { name: "Ingresar" });
    assert.ok(logins.length >= 1);
    assert.ok(logins.every((link) => link.getAttribute("href") === "/login"));
  });

  it("video usa id unico como-funciona en la seccion", () => {
    const { container } = renderPage(<LandingPage />);
    const section = container.querySelector("#como-funciona");
    assert.ok(section);
    assert.equal(section?.tagName.toLowerCase(), "section");
    assert.equal(container.querySelectorAll("#como-funciona").length, 1);
    assert.ok(container.querySelector("#video-title"));
  });

  it("muestra la grilla de situaciones reales sin carrusel", () => {
    const { getByRole, queryByRole, container } = renderPage(<LandingPage />);

    assert.ok(getByRole("heading", { name: /Situaciones reales/i }));
    assert.ok(getByRole("heading", { level: 3, name: /Faltó una persona/i }));
    assert.ok(getByRole("heading", { level: 3, name: /Armá el equipo de mañana/i }));
    assert.ok(getByRole("heading", { level: 3, name: /¿Arrancaron todos los servicios\?/i }));
    assert.ok(getByRole("heading", { level: 3, name: /Mover a alguien sin otro problema/i }));
    const situationsSection = container.querySelector("#situaciones");
    assert.equal(situationsSection?.querySelectorAll("article").length, 4);
    assert.equal(queryByRole("button", { name: "Siguiente" }), null);
  });

  it("whatsapp expone identidad y estado inicial del fichaje", async () => {
    const { getByTestId } = renderPage(<LandingPage />);

    assert.ok(getByTestId("whatsapp-section"));
    assert.ok(getByTestId("whatsapp-phone"));
    assert.equal(getByTestId("whatsapp-device-stage").getAttribute("data-synced"), "false");
    await waitFor(
      () => {
        assert.ok(getByTestId("whatsapp-assignment"));
      },
      { timeout: 5000 },
    );
  });

  it("registra llegada con ubicación en el flujo WhatsApp simple", async () => {
    const { getByRole, getByTestId } = renderPage(<LandingPage />);

    await waitFor(
      () => {
        assert.ok(getByRole("button", { name: "Compartir ubicación" }));
      },
      { timeout: 5000 },
    );
    fireEvent.click(getByRole("button", { name: "Compartir ubicación" }));
    await waitFor(
      () => {
        assert.equal(getByTestId("whatsapp-device-stage").getAttribute("data-synced"), "true");
        assert.ok(getByTestId("whatsapp-location-share"));
        assert.match(getByTestId("whatsapp-phone").textContent ?? "", /llegada fue registrada/i);
      },
      { timeout: 5000 },
    );
  });

  it("hero expone roadmap de caos operativo", () => {
    const { getByTestId } = renderPage(<LandingPage />);
    const roadmap = getByTestId("chaos-roadmap");
    assert.equal(roadmap.getAttribute("data-reduced"), "false");
    assert.equal(roadmap.getAttribute("data-in-view"), "true");
  });

  it("hero mantiene altura del roadmap al togglear animación", () => {
    const { getByTestId } = renderPage(<LandingPage />);
    const roadmap = getByTestId("chaos-roadmap");
    const heightBefore = roadmap.getBoundingClientRect().height;
    roadmap.setAttribute("data-animate", "true");
    roadmap.setAttribute("data-animate", "false");
    const heightAfter = roadmap.getBoundingClientRect().height;
    assert.equal(Math.round(heightBefore), Math.round(heightAfter));
  });

  it("video usa headline Planificá Detectá Resolvé con bajada", () => {
    const { getByRole, getByTestId, container } = renderPage(<LandingPage />);
    const section = container.querySelector("#como-funciona");
    assert.ok(section);
    assert.ok(getByRole("heading", { level: 2, name: /PLANIFICÁ\s+DETECTÁ\s+RESOLVÉ/i }));
    assert.match(section.textContent ?? "", /Mirá cómo Dinamic Operations convierte/i);
    assert.equal(container.querySelectorAll('[data-testid="product-flow-divider"]').length, 0);
    const video = getByTestId("product-video") as HTMLVideoElement;
    assert.equal(video.getAttribute("src"), PRODUCT_VIDEO.desktopSrc);
    assert.equal(video.getAttribute("poster"), PRODUCT_VIDEO.poster);
    assert.equal(video.getAttribute("preload"), "none");
    assert.equal(video.hasAttribute("autoplay"), false);
    assert.equal(video.getAttribute("width"), String(PRODUCT_VIDEO.width));
    assert.equal(video.getAttribute("height"), String(PRODUCT_VIDEO.height));
    assert.equal(video.muted, true);
    assert.equal(video.loop, true);
    fireEvent.pause(video);
    assert.ok(getByRole("button", { name: /Reproducir video demostrativo/i }));
    fireEvent.playing(video);
    assert.ok(getByRole("button", { name: /Activar sonido del video/i }));
  });

  it("difiere el MP4 en mobile y lo habilita desde el botón de reproducción", (t) => {
    const originalMatchMedia = window.matchMedia.bind(window);
    t.mock.method(window, "matchMedia", (query: string) =>
      originalMatchMedia(query === "(max-width: 768px)" ? "all" : query),
    );
    t.mock.method(IntersectionObserver.prototype, "observe", () => {});
    const { getByRole, getByTestId } = renderPage(<LandingPage />);
    const video = getByTestId("product-video") as HTMLVideoElement;
    assert.equal(video.hasAttribute("src"), false);
    const play = t.mock.method(video, "play", async () => {});
    fireEvent.click(getByRole("button", { name: "Reproducir video demostrativo" }));
    assert.equal(video.getAttribute("src"), PRODUCT_VIDEO.mobileSrc);
    assert.equal(play.mock.callCount(), 1);
  });

  it("no muestra éxito falso en el formulario demo sin API configurada", () => {
    const { getByRole, getByText, queryByText } = renderPage(<LandingPage />);
    const submit = getByRole("button", { name: "Solicitá una demo" });
    assert.equal(submit.hasAttribute("disabled"), true);
    assert.ok(getByText(/vinculada al API/i));
    assert.equal(queryByText(/backend/i), null);
    assert.equal(queryByText(/endpoint/i), null);
    assert.equal(queryByText(/Recibimos tu solicitud/i), null);
  });

  it("renderiza el roadmap de caos operativo", () => {
    const { getByTestId } = renderPage(<LandingPage />);
    const roadmap = getByTestId("chaos-roadmap");
    assert.ok(roadmap.textContent?.includes("WhatsApp"));
    assert.equal(roadmap.getAttribute("data-reduced"), "false");
  });

  it("no renderiza secciones duplicadas eliminadas", () => {
    const { queryByText } = renderPage(<LandingPage />);
    assert.equal(queryByText(/Toda tu operación\. Una sola vista\./i), null);
  });

  it("no muestra las secciones independientes de problema y audiencia", () => {
    const { queryByRole, queryByText } = renderPage(<LandingPage />);
    assert.equal(queryByRole("heading", { name: /Coordinar no debería sentirse así/i }), null);
    assert.equal(queryByText(/Chats\. Llamadas\. Planillas\./i), null);
    assert.equal(queryByText(/^Para quién$/i), null);
  });

  it("incorpora textos de audiencia y CTA final en la sección de demo", () => {
    const { getByRole, getByText, container } = renderPage(<LandingPage />);
    assert.ok(getByRole("heading", { name: /Menos tiempo coordinando/i }));
    assert.ok(getByText(/Hecho para operaciones que no pasan en una sola oficina/i));
    const demoSection = container.querySelector("#solicitar-demo");
    assert.ok(demoSection);
    const limpiezaLink = demoSection.querySelector('a[href="/software-empresas-limpieza/"]');
    assert.ok(limpiezaLink);
    assert.match(demoSection.textContent ?? "", /Facility/i);
    assert.match(demoSection.textContent ?? "", /Servicios tercerizados/i);
  });

  it("muestra resumen ejecutivo de operación con métricas demo", () => {
    const { getByRole, getByTestId } = renderPage(<LandingPage />);
    const section = getByTestId("operations-summary-section");
    assert.ok(getByRole("heading", { name: /Toda la operación, en una sola vista/i }));
    assert.match(section.textContent ?? "", /Entendé el estado de tu operación de un vistazo/i);
    assert.match(section.textContent ?? "", /Servicios hoy/i);
    assert.match(section.textContent ?? "", /Cobertura/i);
    assert.match(section.textContent ?? "", /Presentismo/i);
    assert.match(section.textContent ?? "", /Llegadas tarde/i);
    assert.match(section.textContent ?? "", /Reporte del día/i);
    assert.equal(section.textContent?.match(/Ausencia detectada/gi)?.length ?? 0, 0);
  });

  it("en viewport mobile muestra carrusel de situaciones con controles", () => {
    const restoreMatchMedia = installMobileMatchMedia();
    cleanup();
    const { getByTestId, getByRole } = renderPage(<LandingPage />);
    assert.ok(getByTestId("situations-mobile-carousel"));
    assert.ok(getByRole("button", { name: "Siguiente" }));
    assert.equal(
      getByTestId("situations-mobile-carousel").querySelectorAll("article").length,
      4,
    );
    restoreMatchMedia();
  });

  it("en viewport mobile muestra WhatsApp compacto sin panel Operations debajo", async () => {
    const restoreMatchMedia = installMobileMatchMedia();
    cleanup();
    const { getByTestId, getByRole, queryByTestId } = renderPage(<LandingPage />);
    assert.equal(getByTestId("whatsapp-section").getAttribute("data-mobile-layout"), "compact");
    assert.equal(queryByTestId("whatsapp-ops-compact"), null);
    assert.ok(getByTestId("whatsapp-phone"));
    await waitFor(
      () => {
        assert.ok(getByRole("button", { name: "Compartir ubicación" }));
      },
      { timeout: 5000 },
    );
    restoreMatchMedia();
  });

  it("en viewport mobile reduce CTAs demo intermedios y muestra captura fija del tablero en el hero", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "http://api.test.local/api";
    t.after(() => {
      delete env.__VITE_API_URL__;
    });
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/trial-registration")) {
        return Response.json({ data: { enabled: true, available: true } });
      }
      if (url.endsWith("/catalog")) {
        return Response.json({
          data: {
            plans: [{
              planId: "test-custom",
              planKind: "CUSTOM",
              displayName: "Plan a medida",
              marketingFeatures: [],
              tiers: [],
            }],
          },
        });
      }
      return Response.json({ data: {} });
    });

    const restoreMatchMedia = installMobileMatchMedia();
    cleanup();
    try {
      const { container, getByTestId, queryByTestId, findAllByTestId } = renderPage(<LandingPage />);
      assert.ok(getByTestId("hero-mobile-dashboard-still"));
      assert.equal(container.querySelector(".chaosRoadmapHero"), null);
      assert.equal(queryByTestId("cta-post-video"), null);
      assert.equal(queryByTestId("cta-post-situations"), null);

      await findAllByTestId("public-plan-card");

      const { listLandingMobileDemoNavLinks } = await import("./landing-mobile-demo-cta");
      const demoNavLinks = listLandingMobileDemoNavLinks(container);
      assert.equal(demoNavLinks.length, 3, "hero, plan personalizado y footer (header aparte, p. ej. menú móvil)");
      assert.ok(
        demoNavLinks.some((link) => link.closest("section[aria-labelledby='hero-title']")),
      );
      assert.ok(demoNavLinks.some((link) => link.closest("[data-plan-kind='CUSTOM']")));
      assert.ok(demoNavLinks.some((link) => link.closest("footer")));

      const submit = container.querySelector('form#solicitar-demo-form button[type="submit"]');
      assert.ok(submit);
      assert.equal(submit.textContent?.trim(), "Solicitá una demo");
    } finally {
      restoreMatchMedia();
    }
  });

  it("en viewport mobile con catálogo caído mantiene 3 CTAs demo vía fallback comercial y sin banda post-video", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "http://api.test.local/api";
    t.after(() => {
      delete env.__VITE_API_URL__;
    });
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/trial-registration")) {
        return Response.json({ data: { enabled: true, available: true } });
      }
      if (url.endsWith("/catalog")) {
        return new Response(null, { status: 503, statusText: "Unavailable" });
      }
      return Response.json({ data: {} });
    });

    const restoreMatchMedia = installMobileMatchMedia();
    cleanup();
    try {
      const { container, getByTestId, queryByTestId, findByTestId } = renderPage(<LandingPage />);
      await findByTestId("public-plans-unavailable");
      assert.ok(getByTestId("commercial-catalog-demo-fallback"));
      assert.equal(queryByTestId("cta-post-video"), null);
      const { listLandingMobileDemoNavLinks } = await import("./landing-mobile-demo-cta");
      assert.equal(listLandingMobileDemoNavLinks(container).length, 3);
    } finally {
      restoreMatchMedia();
    }
  });

  it("en viewport mobile muestra carrusel del resumen de operación", () => {
    const restoreMatchMedia = installMobileMatchMedia();
    cleanup();
    const { getByTestId } = renderPage(<LandingPage />);
    const section = getByTestId("operations-summary-section");
    assert.ok(getByTestId("ops-summary-mobile-carousel"));
    assert.match(section.textContent ?? "", /Servicios hoy/i);
    assert.match(section.textContent ?? "", /Reporte del día/i);
    restoreMatchMedia();
  });

  it("expone una sola banda CTA en el tablero fusionado y mantiene la del video", () => {
    const { getByTestId, queryByTestId, container } = renderPage(<LandingPage />);

    const postVideo = getByTestId("cta-post-video");
    assert.ok(postVideo.querySelector('a[href="#solicitar-demo"]'));
    assert.ok(postVideo.querySelector('a[href="#situaciones"]'));

    const postSituations = getByTestId("cta-post-situations");
    assert.ok(postSituations.querySelector('a[href="#solicitar-demo"]'));
    assert.ok(postSituations.querySelector('a[href="#como-funciona"]'));

    assert.equal(queryByTestId("cta-post-analytics"), null);
    assert.equal(container.querySelector("#situaciones")?.querySelectorAll("aside[aria-label]").length, 1);
    assert.equal(getByTestId("operations-summary-section").closest("section")?.id, "situaciones");
  });

  it("el menú móvil mantiene foco y se cierra con Escape, selección o toque fuera", () => {
    const { getByRole, container } = renderPage(<LandingPage />);
    const button = getByRole("button", { name: "Menú de navegación" });
    const menu = document.getElementById(button.getAttribute("aria-controls") ?? "");
    assert.ok(menu);
    assert.equal(menu.hidden, true);
    fireEvent.click(button);
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.deepEqual(Array.from(menu.querySelectorAll("a"), (a) => a.textContent), [
      "Cómo funciona", "Control", "Situaciones", "Ingresar", "Solicitá una demo",
    ]);
    const control = menu.querySelector<HTMLAnchorElement>("a[href='#control']");
    assert.ok(control);
    control.focus();
    fireEvent.keyDown(control, { key: "Escape" });
    assert.equal(document.activeElement, button);
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.equal(menu.hidden, true);
    fireEvent.click(button);
    fireEvent.pointerDown(container);
    assert.equal(menu.hidden, true);
    fireEvent.click(button);
    control.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(control);
    assert.equal(menu.hidden, true);
    assert.equal(container.querySelector("#control")?.getAttribute("data-testid"), "whatsapp-section");
  });

  it("no muestra el bloque FAQ de la home, destaca la puesta en marcha junto al CTA y omite el anuncio promocional", () => {
    const { container, getByRole } = renderPage(<LandingPage />);
    assert.equal(container.querySelector("#preguntas-frecuentes-home"), null);
    assert.doesNotMatch(container.textContent ?? "", /¿Qué incluye la prueba\?|¿Cuánto lleva ponerlo en marcha\?/);
    const fact = container.querySelector("[data-testid='home-setup-fact']");
    assert.equal(fact?.textContent, "En menos de una semana lo ponés en marcha");
    const hero = container.querySelector("section[aria-labelledby='hero-title']");
    assert.ok(hero?.contains(fact));
    assert.doesNotMatch(container.textContent ?? "", /TODO \(Nasser\)/);
    assert.doesNotMatch(container.textContent ?? "", /15 días/i);
    const security = getByRole("link", { name: "Seguridad privada" });
    assert.equal(security.getAttribute("href"), "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/");
    assert.equal(container.querySelector('a[href="#comercial"]'), null);
    assert.equal(container.querySelector('[data-slot="launch-offer-hero"]'), null);
  });

  it("navbar muestra lockup horizontal e isotipo para el viewport", () => {
    const { getByRole } = renderPage(<LandingPage />);
    const homeLink = getByRole("link", { name: "Inicio Dinamic Operations" });
    assert.ok(homeLink.querySelector('img[src="/brand/dinamic-operations-logo.png"]'));
    assert.ok(homeLink.querySelector('img[src="/brand/dinamic-operations-isotipo.png"]'));
  });

  it("enlaza la política de privacidad en el footer y bajo el envío de la demo", () => {
    const { getAllByRole, container } = renderPage(<LandingPage />);
    const links = getAllByRole("link", { name: "Política de privacidad" });
    assert.ok(links.length >= 2);
    assert.ok(links.every((link) => link.getAttribute("href") === "/privacidad/"));

    const form = container.querySelector("form#solicitar-demo-form");
    assert.ok(form);
    const submit = form.querySelector('button[type="submit"]');
    const noteLink = form.querySelector('a[href="/privacidad/"]');
    assert.ok(submit);
    assert.ok(noteLink);
    assert.ok(submit.compareDocumentPosition(noteLink) & Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(
      form.textContent?.includes(
        "Al enviar el formulario aceptás que usemos tus datos para contactarte por la demo. Más info en nuestra Política de privacidad.",
      ),
      true,
    );
    assert.equal(form.querySelector('input[type="checkbox"]'), null);
  });

  it("no duplica ids de anclas de navegación tras el montaje", () => {
    const anchorIds = ["como-funciona", "control", "situaciones", "operations-today", "comercial", "solicitar-demo"];
    renderPage(<LandingPage />);
    for (const id of anchorIds) {
      assert.equal(document.querySelectorAll(`#${id}`).length, 1, `id duplicado: ${id}`);
    }
    assert.equal(document.getElementById("home-seo-prerender"), null);
  });

  it("el footer invita a seguir a Dinamic Operations en LinkedIn", () => {
    const { getByRole } = renderPage(<LandingPage />);
    const link = getByRole("link", { name: "Seguinos en LinkedIn" });
    assert.equal(link.tagName, "A");
    assert.equal(link.getAttribute("href"), "https://www.linkedin.com/company/dinamic-operations/");
    assert.equal(link.getAttribute("target"), "_blank");
    assert.equal(link.getAttribute("rel"), "noopener noreferrer");
    assert.equal(link.getAttribute("aria-label"), "Seguinos en LinkedIn");
    assert.ok(link.tabIndex >= 0);
    assert.ok(link.querySelector("svg"));
    assert.ok(link.closest("footer"));
  });

  it("navbar y footer mantienen Ingresar y solicitar demo", () => {
    const { getAllByRole } = renderPage(<LandingPage />);
    const logins = getAllByRole("link", { name: "Ingresar" });
    assert.ok(logins.every((link) => link.getAttribute("href") === "/login"));
    const demoLinks = getAllByRole("link", { name: /Solicitá una demo/i });
    assert.ok(demoLinks.length >= 2);
    assert.ok(demoLinks.some((link) => link.getAttribute("href") === "#solicitar-demo"));
    assert.ok(getAllByRole("link", { name: "Cómo funciona" }).length >= 1);
    assert.ok(getAllByRole("link", { name: "Situaciones" }).length >= 1);
  });

  it("coloca la sección comercial después de WhatsApp y antes de situaciones reales", () => {
    const { getByTestId } = renderPage(<LandingPage />);
    const whatsapp = getByTestId("whatsapp-section");
    const commercial = getByTestId("commercial-section");
    const situations = document.getElementById("situaciones");
    assert.ok(whatsapp && commercial && situations);
    assert.ok(whatsapp.compareDocumentPosition(commercial) & Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(commercial.compareDocumentPosition(situations) & Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("expone estado de animación comercial al entrar en viewport", async () => {
    const { getByTestId } = renderPage(<LandingPage />);
    const commercial = getByTestId("commercial-section");
    assert.equal(commercial.getAttribute("data-reduced"), "false");
    await waitFor(
      () => {
        assert.equal(commercial.getAttribute("data-in-view"), "true");
      },
      { timeout: 3000 },
    );
  });

  describe("catálogo comercial público", () => {
    const previousFetch = globalThis.fetch;
    const globalWithVite = globalThis as { __VITE_API_URL__?: string };

    before(() => {
      globalWithVite.__VITE_API_URL__ = "http://api.test.local/api";
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.includes("/public/commercial/catalog")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                asOf: "2026-06-01T00:00:00.000Z",
                plans: [
                  {
                    planId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                    planKind: "CUSTOM",
                    sortOrder: 0,
                    displayName: "Plan Personalizado",
                    description: "Propuesta a medida",
                    marketingBadge: "A medida",
                    marketingDrive: "Diseñamos la solución con tu equipo",
                    marketingDescription: "Para operaciones complejas",
                    marketingFeatures: ["Consultoría comercial", "Implementación guiada"],
                    tiers: [],
                  },
                  {
                    planId: "11111111-1111-4111-8111-111111111111",
                    planKind: "STANDARD",
                    sortOrder: 10,
                    displayName: "Plan Lanzamiento",
                    description: "Incorporación guiada",
                    marketingBadge: null,
                    marketingDrive: "Empezá con soporte de incorporación",
                    marketingDescription: null,
                    marketingFeatures: ["Onboarding", "Soporte inicial"],
                    tiers: [
                      {
                        tierId: "22222222-2222-4222-8222-222222222222",
                        sortOrder: 0,
                        displayName: "Incluye hasta 100",
                        seatMin: 1,
                        seatMax: 100,
                        priceOptions: [
                          {
                            priceId: "33333333-3333-4333-8333-333333333333",
                            amount: "300.000000",
                            currency: "USD",
                            billingPeriod: "MONTHLY",
                            priceKind: "REGULAR",
                            promotional: false,
                            effectiveTo: null,
                          },
                        ],
                      },
                      {
                        tierId: "44444444-4444-4444-8444-444444444444",
                        sortOrder: 10,
                        displayName: "Hasta 250",
                        seatMin: 1,
                        seatMax: 250,
                        priceOptions: [
                          {
                            priceId: "55555555-5555-4555-8555-555555555555",
                            amount: "450.000000",
                            currency: "USD",
                            billingPeriod: "MONTHLY",
                            priceKind: "REGULAR",
                            promotional: false,
                            effectiveTo: null,
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            }),
          } as Response;
        }
        return previousFetch(input);
      };
    });

    after(() => {
      globalThis.fetch = previousFetch;
      delete globalWithVite.__VITE_API_URL__;
    });

    it("expone incorporación, planes del catálogo y condiciones comerciales", async () => {
      const { getByRole, getByTestId, findAllByTestId, findByRole } = renderPage(<LandingPage />);
      const section = getByTestId("commercial-section");
      assert.ok(getByRole("heading", { name: /Todo lo que necesitás para empezar/i }));
      const cards = await findAllByTestId("public-plan-card");
      assert.equal(cards.length, 2);
      assert.equal(cards[0]?.getAttribute("data-plan-kind"), "CUSTOM");
      assert.equal(cards[1]?.getAttribute("data-plan-kind"), "STANDARD");
      assert.doesNotMatch(section.textContent ?? "", /Etapa de lanzamiento/i);
      assert.match(section.textContent ?? "", /A medida/i);
      assert.match(section.textContent ?? "", /Empezá con soporte de incorporación/i);
      assert.match(section.textContent ?? "", /Diseñamos la solución con tu equipo/i);
      assert.match(section.textContent ?? "", /Consultoría comercial/i);
      assert.match(section.textContent ?? "", /Onboarding/i);
      await findByRole("heading", { name: "Plan Personalizado", level: 3 });
      await findByRole("heading", { name: "Plan Lanzamiento", level: 3 });
      assert.match(section.textContent ?? "", /A medida/i);
      assert.match(section.textContent ?? "", /US\$|USD/);
      assert.match(section.textContent ?? "", /Hasta 100 colaboradores/);
      assert.match(section.textContent ?? "", /Hasta 250 colaboradores/);
    });

    it("CTA comerciales apuntan a registro y contacto de ventas", async () => {
      const { findAllByTestId } = renderPage(<LandingPage />);
      const cards = await findAllByTestId("public-plan-card");
      assert.equal(cards.length, 2);
      const customCard = cards[0];
      const standardCard = cards[1];
      assert.ok(
        Array.from(customCard.querySelectorAll("a")).some(
          (link) =>
            link.textContent === "Solicitá una demo" && link.getAttribute("href") === "#solicitar-demo",
        ),
      );
      assert.ok(
        Array.from(standardCard.querySelectorAll("a")).some(
          (link) =>
            link.textContent === "Elegir este plan" &&
            (link.getAttribute("href") ?? "").includes("/registro?") &&
            (link.getAttribute("href") ?? "").includes("planId="),
        ),
      );
    });
  });

  it("la FAQ y la tarjeta trial coinciden con el catálogo aunque no haya duración válida", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "http://api.test.local/api";
    t.after(() => {
      delete env.__VITE_API_URL__;
    });

    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/trial-registration")) {
        return Response.json({ data: { enabled: true, available: true } });
      }
      assert.ok(url.endsWith("/catalog"), url);
      return Response.json({
        data: {
          plans: [{
            planId: "test-trial-no-days",
            offerKind: "TRIAL",
            planKind: "STANDARD",
            displayName: "Prueba gratis",
            marketingFeatures: [],
            trialLimits: {
              durationDays: 0,
              seatMax: 5,
              locationMax: 2,
              whatsappDailyTurns: 10,
              whatsappWeeklyTurns: 30,
              whatsappDailyOutbounds: 10,
              whatsappWeeklyOutbounds: 30,
              registrationAvailable: true,
            },
            tiers: [],
          }],
        },
      });
    });

    const { container, findByTestId } = renderPage(<LandingPage />);
    await findByTestId("trial-registration-cta");
    const trialCard = container.querySelector("[data-offer-kind='TRIAL']");
    assert.ok(trialCard);
    const trialIncludesTitle = [...trialCard.querySelectorAll("p")].find((node) => node.textContent?.trim() === "Incluye");
    assert.ok(trialIncludesTitle);
    const trialIncludeItems = [...trialIncludesTitle!.nextElementSibling!.querySelectorAll("li")].map((node) =>
      node.textContent?.trim(),
    );
    assert.deepEqual(trialIncludeItems, [
      "Hasta 5 colaboradores",
      "Hasta 2 ubicaciones operativas",
      "Hasta 10 conversaciones de WhatsApp por día (30 por semana)",
      "Hasta 10 mensajes de WhatsApp enviados por día (30 por semana)",
    ]);

    const schema = document.createElement("script");
    schema.id = FAQ_SCHEMA_ID;
    schema.type = "application/ld+json";
    schema.textContent = buildFaqJsonLd(LANDING_FAQ.items);
    document.head.append(schema);
    t.after(() => schema.remove());

    const { FaqPage } = await import("./FaqPage");
    const faq = renderPage(<FaqPage />);
    const expectedAnswer = trialIncludeItems.join(". ") + ".";
    await waitFor(() => {
      const answer = faq.container.querySelector(`[data-faq-id="${LANDING_FAQ_IDS.trialIncludes}"] p`);
      assert.equal(answer?.textContent, expectedAnswer);
      const matchingQuestion = JSON.parse(schema.textContent ?? "").mainEntity.find(
        (item: { name: string }) => item.name === "¿Qué incluye la prueba?",
      );
      assert.equal(matchingQuestion?.acceptedAnswer.text, expectedAnswer);
      assert.equal(document.querySelectorAll('script[type="application/ld+json"]').length, 1);
    });
  });

  it("la tarjeta trial muestra texto por defecto si el catálogo no trae trialLimits", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "http://api.test.local/api";
    t.after(() => {
      delete env.__VITE_API_URL__;
    });

    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/trial-registration")) {
        return Response.json({ data: { enabled: true, available: true } });
      }
      assert.ok(url.endsWith("/catalog"), url);
      return Response.json({
        data: {
          plans: [{
            planId: "test-trial-no-limits",
            offerKind: "TRIAL",
            planKind: "STANDARD",
            displayName: "Prueba gratis",
            marketingFeatures: [],
            tiers: [],
          }],
        },
      });
    });

    const { container } = renderPage(<LandingPage />);
    await waitFor(() => {
      assert.ok(container.querySelector("[data-offer-kind='TRIAL']"));
    });
    const trialCard = container.querySelector("[data-offer-kind='TRIAL']");
    assert.ok(trialCard);
    assert.ok(
      trialCard.textContent?.includes(
        "Probá Dinamic Operations sin costo, con colaboradores, ubicaciones y WhatsApp incluidos.",
      ),
    );
    assert.equal([...trialCard.querySelectorAll("p")].some((node) => node.textContent?.trim() === "Incluye"), false);
    assert.doesNotMatch(trialCard.textContent ?? "", /Hasta \d+ colaboradores/);
  });

  it("corrige el CTA post-video sin mensaje de personalización", () => {
    const { getByTestId, queryByText } = renderPage(<LandingPage />);
    const postVideo = getByTestId("cta-post-video");
    assert.match(
      postVideo.textContent ?? "",
      /herramientas de Dinamic Operations para gestionar tus servicios/i,
    );
    assert.equal(queryByText(/puede adaptarse a tus servicios/i), null);
  });
});

describe("promoción ARS en catálogo y oferta pública", () => {
  it("muestra $ 500.000/mes y copy bancaria ARS sin mencionar FX", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    t.after(() => {
      delete env.__VITE_API_URL__;
    });
    const plan = {
      planId: "launch",
      planCode: "LANZAMIENTO",
      planKind: "STANDARD",
      displayName: "Plan Lanzamiento",
      marketingFeatures: ["Soporte incluido"],
      tiers: [{
        tierId: "tier",
        seatMin: 1,
        seatMax: null,
        priceOptions: [{ priceId: "price", billingPeriod: "MONTHLY", amount: "500000", currency: "ARS" }],
      }],
    };
    const promotion = {
      billingPlanId: plan.planId,
      promotionCode: "ARGENTINA_LAUNCH_2027",
      displayName: "Lanzamiento Argentina 2027",
      referenceMonthlyAmount: "500000",
      referenceCurrency: "ARS",
      settlementNote: "Pago de un importe fijo en pesos argentinos por transferencia bancaria.",
      registrationEligible: true,
      registrationPath: "https://app.dinamicoperations.com/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027",
      stages: [
        { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1: prueba gratuita sin compromiso." },
        { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Meses siguientes (2): bonificación completa." },
        {
          stageOrder: 3,
          stageKind: "PAID_COMMITMENT",
          periodCount: 12,
          summary: "12 meses pagos con compromiso; pago en pesos argentinos por transferencia bancaria.",
        },
      ],
    };
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      if (String(input).endsWith("/catalog")) {
        return Response.json({ data: { plans: [plan] } });
      }
      if (String(input).endsWith("/launch-promotion")) {
        return Response.json({ data: { available: true, promotion } });
      }
      return new Response(null, { status: 404 });
    });
    const view = renderPage(<LandingPage />);
    const card = await view.findByTestId("public-plan-card");
    assert.equal(card.getAttribute("data-promo-active"), "true");
    assert.match(view.container.textContent ?? "", /\$[\s\u00a0]*500\.?000\s*\/\s*mes/);
    assert.ok(view.getByText("Pago de un importe fijo en pesos argentinos por transferencia bancaria."));
    assert.doesNotMatch(view.container.textContent ?? "", /cotización FX|En ARS según la cotización/i);
  });
});

describe("promoción integrada en el catálogo público", () => {
  for (const scenario of ["active", "unavailable", "other-plan"] as const) {
    it(`renderiza la tarjeta y CTA correctos con promoción ${scenario}`, async (t) => {
      const env = globalThis as { __VITE_API_URL__?: string };
      env.__VITE_API_URL__ = "https://api.test.local/api";
      t.after(() => { delete env.__VITE_API_URL__; });
      const plan = {
        planId: "launch",
        planCode: "LANZAMIENTO",
        planKind: "STANDARD",
        displayName: "Plan Lanzamiento",
        marketingFeatures: ["Soporte incluido"],
        tiers: [{
          tierId: "tier",
          seatMin: 1,
          seatMax: null,
          priceOptions: [{ priceId: "price", billingPeriod: "MONTHLY", amount: "300", currency: "USD" }],
        }],
      };
      const promotion = {
        billingPlanId: scenario === "other-plan" ? "different" : plan.planId,
        promotionCode: "ARGENTINA_LAUNCH_2027",
        displayName: "Lanzamiento Argentina 2027",
        description: "Borrador de referencia",
        referenceMonthlyAmount: "300",
        referenceCurrency: "USD",
        settlementNote: "Pagás por transferencia bancaria.",
        registrationEligible: true,
        registrationPath: "https://app.dinamicoperations.com/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027",
        stages: [
          { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1: prueba gratis sin compromiso." },
          { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Meses 2 y 3: 100% bonificados al continuar." },
          { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
        ],
      };
      t.mock.method(globalThis, "fetch", async (input: unknown) => {
        if (String(input).endsWith("/catalog")) {
          return Response.json({ data: { plans: [plan] } });
        }
        if (String(input).endsWith("/launch-promotion")) {
          return Response.json({ data: { available: scenario !== "unavailable", promotion } });
        }
        return new Response(null, { status: 404 });
      });
      const view = renderPage(<LandingPage />);
      const card = await view.findByTestId("public-plan-card");
      assert.equal(card.parentElement?.getAttribute("data-count"), "1");

      if (scenario === "active") {
        const bar = await view.findByRole("link", { name: /Lanzamiento Argentina 2027: 3 meses gratis/ });
        assert.equal(bar.getAttribute("href"), "#comercial");
        assert.equal(bar.previousElementSibling?.tagName, "HEADER");
        assert.equal(bar.nextElementSibling?.tagName, "MAIN");
        assert.doesNotMatch(bar.textContent ?? "", /Ver plan/);
        assert.match(bar.textContent ?? "", /3 meses gratis en Plan Lanzamiento/);
        assert.equal(card.getAttribute("data-promo-active"), "true");
        assert.equal(card.querySelector("ol")?.children.length, 3);
        assert.ok(view.getByText(/PROMOCIÓN ACTIVA · 3 MESES GRATIS/));
        assert.equal(card.querySelector("p > strong")?.textContent, "3 meses gratis");
        assert.ok(view.getByText(/después, USD\s*300 \/ mes/));
        assert.ok(view.getByText("MESES 2 Y 3"));
        assert.ok(view.getByText("DESPUÉS · 12 MESES PAGOS"));
        assert.ok(view.getByText("DIFERENCIALES"));
        assert.equal(card.querySelector("footer a + p")?.textContent, "Aplica promo Lanzamiento Argentina 2027");
        assert.equal(view.getByRole("link", { name: "Elegir este plan" }).getAttribute("href"), promotion.registrationPath);
      } else {
        assert.equal(view.container.querySelector('a[href="#comercial"]'), null);
        assert.equal(card.getAttribute("data-promo-active"), null);
        assert.match(card.textContent ?? "", /Plan mensual.*USD\s*300.*\/ mes/);
        assert.match(view.getByRole("link", { name: "Elegir este plan" }).getAttribute("href") ?? "", /\/registro\?planId=launch/);
      }

      assert.doesNotMatch(view.container.textContent ?? "", /Borrador de referencia|Desde 1 colaboradores/);
    });
  }
});

describe("promoción con UUIDs en distinto casing (MSSQL UNIQUEIDENTIFIER)", () => {
  it("muestra la barra superior y la tarjeta promo aunque el catálogo devuelva el planId en mayúsculas", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    t.after(() => { delete env.__VITE_API_URL__; });
    const plan = {
      planId: "3F2B8C1E-9A4D-4E6F-8B7A-1C2D3E4F5A6B",
      planCode: "LANZAMIENTO",
      planKind: "STANDARD",
      displayName: "Plan Lanzamiento",
      marketingFeatures: ["Soporte incluido"],
      tiers: [{
        tierId: "tier",
        seatMin: 1,
        seatMax: null,
        priceOptions: [{ priceId: "price", billingPeriod: "MONTHLY", amount: "300", currency: "USD" }],
      }],
    };
    const promotion = {
      billingPlanId: "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
      promotionCode: "ARGENTINA_LAUNCH_2027",
      displayName: "Lanzamiento Argentina 2027",
      description: null,
      referenceMonthlyAmount: "300",
      referenceCurrency: "USD",
      settlementNote: "Pagás por transferencia bancaria.",
      registrationEligible: true,
      registrationPath: "https://app.dinamicoperations.com/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027",
      stages: [
        { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1: prueba gratis sin compromiso." },
        { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Meses 2 y 3: 100% bonificados al continuar." },
        { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
      ],
    };
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      if (String(input).endsWith("/catalog")) {
        return Response.json({ data: { plans: [plan] } });
      }
      if (String(input).endsWith("/launch-promotion")) {
        return Response.json({ data: { available: true, promotion } });
      }
      return new Response(null, { status: 404 });
    });
    const view = renderPage(<LandingPage />);
    const card = await view.findByTestId("public-plan-card");

    const bar = await view.findByRole("link", { name: /Lanzamiento Argentina 2027: 3 meses gratis/ });
    assert.equal(bar.previousElementSibling?.tagName, "HEADER");
    assert.equal(bar.nextElementSibling?.tagName, "MAIN");
    assert.doesNotMatch(bar.textContent ?? "", /Ver plan/);
    assert.match(bar.textContent ?? "", /3 meses gratis en Plan Lanzamiento/);

    await waitFor(() => assert.equal(card.getAttribute("data-promo-active"), "true"));
    assert.equal(card.parentElement?.getAttribute("data-count"), "1");
    assert.ok(view.getByText(/PROMOCIÓN ACTIVA · 3 MESES GRATIS/));
    assert.equal(view.getByRole("link", { name: "Elegir este plan" }).getAttribute("href"), promotion.registrationPath);
  });
});
