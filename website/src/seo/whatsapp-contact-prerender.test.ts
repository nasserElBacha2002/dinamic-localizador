import assert from "node:assert/strict";
import { it } from "node:test";
import { Window } from "happy-dom";
import { buildEditorialIndex, buildEditorialPage } from "../../vite-plugins/editorial-html";
import { buildHomePrerenderHtml } from "../../vite-plugins/home-prerender-html";
import { editorialPages } from "../content/editorial";

it("publica los enlaces de WhatsApp en el HTML inicial de home y editorial", () => {
  const window = new Window();
  const href = "https://wa.me/541139526563";
  const selector = `a[href='${href}']`;
  const cases = [
    { html: buildHomePrerenderHtml(), scopes: ["header", "#solicitar-demo", "footer"] },
    { html: buildEditorialIndex(), scopes: ["footer"] },
    ...editorialPages.map((page) => ({ html: buildEditorialPage(page), scopes: ["footer"] })),
  ];
  for (const { html, scopes } of cases) {
    const document = new window.DOMParser().parseFromString(html, "text/html");
    assert.equal(document.querySelectorAll(selector).length, scopes.length);
    assert.doesNotMatch(html, /4426[\s-]*3813/);
    for (const scope of scopes) {
      const link = document.querySelector(`${scope} ${selector}`);
      assert.ok(link, scope);
      assert.equal(link.textContent, "WhatsApp +54 11 3952-6563");
      assert.equal(link.getAttribute("target"), "_blank");
      assert.equal(link.getAttribute("rel"), "noopener noreferrer");
    }
  }
});
