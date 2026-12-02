import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicRegistrationActorUserIdSchema } from "./env";

describe("PUBLIC_REGISTRATION_ACTOR_USER_ID", () => {
  it("treats a blank compose default as unset", () => {
    assert.equal(publicRegistrationActorUserIdSchema.parse(""), undefined);
    assert.equal(publicRegistrationActorUserIdSchema.parse("   "), undefined);
    assert.equal(publicRegistrationActorUserIdSchema.parse(undefined), undefined);
  });

  it("accepts a uuid", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    assert.equal(publicRegistrationActorUserIdSchema.parse(id), id);
  });

  it("rejects a non-uuid value", () => {
    assert.equal(publicRegistrationActorUserIdSchema.safeParse("not-a-uuid").success, false);
  });
});
