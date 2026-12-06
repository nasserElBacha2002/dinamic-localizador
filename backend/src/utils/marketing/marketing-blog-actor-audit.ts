import type { MarketingBlogActor } from "../../types/marketing-blog-actor";

export const marketingBlogActorToAuditFields = (
  actor: MarketingBlogActor,
): { actorUserId: string | null; actorCredentialId: string | null } => {
  if (actor.kind === "user") {
    return { actorUserId: actor.userId, actorCredentialId: null };
  }
  return { actorUserId: null, actorCredentialId: actor.credentialId };
};

export const marketingBlogActorToAuthorFields = (
  actor: MarketingBlogActor,
): { authorUserId: string | null; authorCredentialId: string | null } => {
  if (actor.kind === "user") {
    return { authorUserId: actor.userId, authorCredentialId: null };
  }
  return { authorUserId: null, authorCredentialId: actor.credentialId };
};

export const marketingBlogActorToCreatorFields = (
  actor: MarketingBlogActor,
): {
  createdByUserId: string | null;
  createdByCredentialId: string | null;
  createdByIntegrationIdentityId: string | null;
} => {
  if (actor.kind === "user") {
    return {
      createdByUserId: actor.userId,
      createdByCredentialId: null,
      createdByIntegrationIdentityId: null,
    };
  }
  return {
    createdByUserId: null,
    createdByCredentialId: actor.credentialId,
    createdByIntegrationIdentityId: actor.integrationIdentityId,
  };
};