import assert from "node:assert/strict";
import { findIntegrationPlatformAdmin } from "./integration-platform-admin";
import { platformCompanyService } from "../services/companies/platform-company.service";
import type { CreatePlatformCompanyInput } from "../schemas/platform-company.schema";

/**
 * Creates a company via the invitation-based platform API (owner invitation email only).
 * Does not create an ACTIVE owner user or membership — HTTP tests must provision their own auth user.
 * Uses the seeded CI platform admin as invitation actor when actorUserId is omitted.
 */
export async function createPlatformCompanyFixture(
  input: CreatePlatformCompanyInput,
  actorUserId?: string,
): Promise<Awaited<ReturnType<typeof platformCompanyService.createCompany>>> {
  let actorId = actorUserId;
  if (!actorId) {
    const admin = await findIntegrationPlatformAdmin();
    assert.ok(admin?.isPlatformAdmin, "platform superadmin must exist for company fixtures");
    actorId = admin.id;
  }
  return platformCompanyService.createCompany(input, actorId);
}
