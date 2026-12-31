import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

describe("submitPublicPromotionRegistration", () => {
  afterEach(() => {
    mock.reset();
  });

  it("reintenta una sola vez sin atribución ante 400 y conserva la clave", async () => {
    const { submitPublicPromotionRegistration } = await import("./public-promotion-registration.api");
    const { apiClient } = await import("./client");
    const calls: unknown[][] = [];
    mock.method(apiClient, "post", async (url: string, body: unknown) => {
      calls.push([url, body]);
      if (calls.length === 1) {
        const error = new Error("bad request") as Error & { response?: { status: number } };
        error.response = { status: 400 };
        throw error;
      }
      return { data: { data: { requestId: "req-1" } } };
    });

    const body = {
      registrationRequestKey: "idem-key-12345678",
      promotionCode: "ARGENTINA_LAUNCH_2027",
      company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email: "owner@example.com" },
      attribution: { utm_source: "google" },
    };
    const result = await submitPublicPromotionRegistration(body);
    assert.equal(calls.length, 2);
    assert.equal((calls[1]![1] as { registrationRequestKey: string }).registrationRequestKey, body.registrationRequestKey);
    assert.equal("attribution" in (calls[1]![1] as object), false);
    assert.deepEqual(result, { requestId: "req-1" });
  });

  it("no reintenta ante errores distintos de 400", async () => {
    const { submitPublicPromotionRegistration } = await import("./public-promotion-registration.api");
    const { apiClient } = await import("./client");
    mock.method(apiClient, "post", async () => {
      const error = new Error("server") as Error & { response?: { status: number } };
      error.response = { status: 503 };
      throw error;
    });

    await assert.rejects(
      submitPublicPromotionRegistration({
        registrationRequestKey: "idem-key-12345678",
        promotionCode: "ARGENTINA_LAUNCH_2027",
        company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
        owner: { name: "Owner", email: "owner@example.com" },
        attribution: { utm_source: "google" },
      }),
    );
    assert.equal((apiClient.post as { mock: { callCount: () => number } }).mock.callCount(), 1);
  });
});