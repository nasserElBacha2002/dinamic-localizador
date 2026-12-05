export type MarketingBlogHumanActor = {
  kind: "user";
  userId: string;
};

export type MarketingBlogCredentialActor = {
  kind: "credential";
  credentialId: string;
  integrationIdentityId: string;
};

export type MarketingBlogActor = MarketingBlogHumanActor | MarketingBlogCredentialActor;

export const marketingBlogHumanActor = (userId: string): MarketingBlogHumanActor => ({
  kind: "user",
  userId,
});

export const marketingBlogCredentialActor = (
  credentialId: string,
  integrationIdentityId: string,
): MarketingBlogCredentialActor => ({
  kind: "credential",
  credentialId,
  integrationIdentityId,
});