import sql from "mssql";
import { BILLING_CUSTOM_PUBLIC_PLAN_CODE, BILLING_PUBLIC_OFFER_PLAN_CODES } from "../../constants/billing-public-offer";
import {
  BILLING_TRIAL_PLAN_CODE,
  BILLING_TRIAL_TIER_CODE,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { seedBillingTrialPlan } from "./billing-trial-plan.seed";
import {
  type CommercialCatalogPlanSnapshot,
  type CommercialCatalogSeedAction,
  type CommercialCatalogSeedMode,
  CommercialCatalogSeedError,
  assertCommercialCatalogPurgeAllowed,
  buildCustomPublicMarketing,
  buildTrialPublicMarketing,
  resolveCommercialCatalogSeedAction,
} from "./billing-commercial-catalog-seed-plan";

export type CommercialCatalogSeedRequest = {
  mode: CommercialCatalogSeedMode;
  dryRun: boolean;
  purgeUnreferenced: boolean;
  /** Integration tests only. The npm script never sets this. */
  allowEphemeralDatabase?: boolean;
};

export type CommercialCatalogSeedPlanResult = {
  planCode: string;
  displayName: string;
  isActive: boolean;
  isPublicForNewSubscription: boolean;
  referenced: boolean;
  action: CommercialCatalogSeedAction;
  status: "planned" | "applied" | "unchanged" | "blocked";
};

export type CommercialCatalogSeedReport = {
  mode: CommercialCatalogSeedMode;
  dryRun: boolean;
  purgeUnreferenced: boolean;
  databaseName: string;
  plans: CommercialCatalogSeedPlanResult[];
};

const loadReferencedPlanIds = async (): Promise<Set<string>> => {
  const result = await getPool().request().query(`
    SELECT p.id AS plan_id
    FROM dbo.billing_plans p
    WHERE EXISTS (
        SELECT 1 FROM dbo.billing_subscriptions s WHERE s.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1 FROM dbo.billing_subscription_terms t WHERE t.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1
        FROM dbo.billing_plan_prices price
        INNER JOIN dbo.billing_plan_tiers tier ON tier.id = price.billing_plan_tier_id
        WHERE tier.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_plan_tiers tier ON tier.id = t.billing_plan_tier_id
        WHERE tier.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1 FROM dbo.company_registration_requests r WHERE r.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1
        FROM dbo.company_registration_requests r
        INNER JOIN dbo.billing_plan_tiers tier ON tier.id = r.billing_plan_tier_id
        WHERE tier.billing_plan_id = p.id
      )
      OR EXISTS (
        SELECT 1 FROM dbo.billing_commercial_promotions promo WHERE promo.billing_plan_id = p.id
      )
  `);
  return new Set((result.recordset as Array<{ plan_id: string }>).map((row) => String(row.plan_id)));
};

const snapshotPlans = async (): Promise<CommercialCatalogPlanSnapshot[]> => {
  const [plans, referenced] = await Promise.all([
    billingPlanRepository.list(),
    loadReferencedPlanIds(),
  ]);
  return plans.map((plan) => ({
    id: plan.id,
    planCode: plan.planCode,
    displayName: plan.displayName,
    isActive: plan.isActive,
    isPublicForNewSubscription: plan.isPublicForNewSubscription,
    referenced: referenced.has(plan.id),
  }));
};

const ensurePublicOffers = async (): Promise<void> => {
  await seedBillingTrialPlan();
  const trialMarketing = buildTrialPublicMarketing();
  const trial = await billingPlanRepository.findByCode(BILLING_TRIAL_PLAN_CODE);
  if (!trial) {
    throw new CommercialCatalogSeedError("Trial plan was not created by the existing trial seed.");
  }
  await billingPlanRepository.updateMetadata(trial.id, {
    ...trialMarketing,
    isActive: true,
    isPublicForNewSubscription: true,
  });
  const tiers = await billingPlanTierRepository.listByPlanId(trial.id);
  const tier = tiers.find((row) => row.tierCode === BILLING_TRIAL_TIER_CODE);
  if (tier) {
    await billingPlanTierRepository.update(tier.id, {
      displayName: `Hasta ${defaultTrialSeatMax()} colaboradores`,
      seatMin: 1,
      seatMax: defaultTrialSeatMax(),
      isActive: true,
    });
  }

  const customMarketing = buildCustomPublicMarketing();
  const existingCustom = await billingPlanRepository.findByCode(BILLING_CUSTOM_PUBLIC_PLAN_CODE);
  if (!existingCustom) {
    await billingPlanRepository.insert({
      planCode: BILLING_CUSTOM_PUBLIC_PLAN_CODE,
      planKind: "CUSTOM",
      ...customMarketing,
      isActive: true,
      isPublicForNewSubscription: true,
    });
    return;
  }
  await billingPlanRepository.updateMetadata(existingCustom.id, {
    ...customMarketing,
    planKind: "CUSTOM",
    isActive: true,
    isPublicForNewSubscription: true,
  });
};

const deleteUnreferencedPlan = async (planId: string): Promise<"applied" | "blocked"> => {
  if (process.env.NODE_ENV === "production") {
    throw new CommercialCatalogSeedError("COMMERCIAL_CATALOG_PURGE_FORBIDDEN_IN_PRODUCTION");
  }
  const pool = getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const stillReferenced = await new sql.Request(transaction)
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`
        SELECT 1 AS found
        WHERE EXISTS (SELECT 1 FROM dbo.billing_subscriptions WHERE billing_plan_id = @planId)
          OR EXISTS (SELECT 1 FROM dbo.billing_subscription_terms WHERE billing_plan_id = @planId)
          OR EXISTS (
            SELECT 1
            FROM dbo.billing_plan_prices price
            INNER JOIN dbo.billing_plan_tiers tier ON tier.id = price.billing_plan_tier_id
            WHERE tier.billing_plan_id = @planId
          )
          OR EXISTS (
            SELECT 1
            FROM dbo.billing_subscription_terms term
            INNER JOIN dbo.billing_plan_tiers tier ON tier.id = term.billing_plan_tier_id
            WHERE tier.billing_plan_id = @planId
          )
          OR EXISTS (SELECT 1 FROM dbo.company_registration_requests WHERE billing_plan_id = @planId)
          OR EXISTS (
            SELECT 1
            FROM dbo.company_registration_requests request
            INNER JOIN dbo.billing_plan_tiers tier ON tier.id = request.billing_plan_tier_id
            WHERE tier.billing_plan_id = @planId
          )
          OR EXISTS (
            SELECT 1 FROM dbo.billing_commercial_promotions promo WHERE promo.billing_plan_id = @planId
          )
      `);
    if (stillReferenced.recordset[0]) {
      await transaction.rollback();
      return "blocked";
    }

    await new sql.Request(transaction)
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`
        DELETE FROM dbo.billing_plan_tiers
        WHERE billing_plan_id = @planId
          AND NOT EXISTS (
            SELECT 1 FROM dbo.billing_plan_prices price WHERE price.billing_plan_tier_id = dbo.billing_plan_tiers.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM dbo.billing_subscriptions s WHERE s.billing_plan_tier_id = dbo.billing_plan_tiers.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM dbo.billing_subscription_terms t WHERE t.billing_plan_tier_id = dbo.billing_plan_tiers.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM dbo.company_registration_requests r WHERE r.billing_plan_tier_id = dbo.billing_plan_tiers.id
          )
      `);

    const deleted = await new sql.Request(transaction)
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`
        DELETE FROM dbo.billing_plans
        WHERE id = @planId
          AND NOT EXISTS (SELECT 1 FROM dbo.billing_plan_tiers tier WHERE tier.billing_plan_id = @planId)
          AND NOT EXISTS (SELECT 1 FROM dbo.billing_subscriptions s WHERE s.billing_plan_id = @planId)
          AND NOT EXISTS (SELECT 1 FROM dbo.billing_subscription_terms t WHERE t.billing_plan_id = @planId)
          AND NOT EXISTS (SELECT 1 FROM dbo.company_registration_requests r WHERE r.billing_plan_id = @planId)
          AND NOT EXISTS (
            SELECT 1 FROM dbo.billing_commercial_promotions promo WHERE promo.billing_plan_id = @planId
          )
      `);
    await transaction.commit();
    return Number(deleted.rowsAffected[0] ?? 0) > 0 ? "applied" : "blocked";
  } catch (error) {
    try {
      await transaction.rollback();
    } catch {
      // preserve root
    }
    throw error;
  }
};

const applyAction = async (
  plan: CommercialCatalogPlanSnapshot,
  action: CommercialCatalogSeedAction,
): Promise<CommercialCatalogSeedPlanResult["status"]> => {
  if (action === "unchanged" || action === "upsert-public") {
    return action === "unchanged" ? "unchanged" : "applied";
  }
  if (action === "unpublish") {
    await billingPlanRepository.updateMetadata(plan.id, { isPublicForNewSubscription: false });
    return "applied";
  }
  if (action === "unpublish-and-deactivate") {
    await billingPlanRepository.updateMetadata(plan.id, {
      isPublicForNewSubscription: false,
      isActive: false,
    });
    return "applied";
  }
  return deleteUnreferencedPlan(plan.id);
};

export const inspectCommercialCatalogSeed = async (
  request: CommercialCatalogSeedRequest,
): Promise<CommercialCatalogSeedReport> => {
  assertCommercialCatalogPurgeAllowed({
    mode: request.mode,
    purgeUnreferenced: request.purgeUnreferenced,
    nodeEnv: process.env.NODE_ENV,
  });
  const plans = await snapshotPlans();
  for (const planCode of BILLING_PUBLIC_OFFER_PLAN_CODES) {
    if (!plans.some((plan) => plan.planCode === planCode)) {
      plans.push({
        id: "",
        planCode,
        displayName: planCode,
        isActive: false,
        isPublicForNewSubscription: false,
        referenced: false,
      });
    }
  }
  const databaseName = String((await getPool().request().query("SELECT DB_NAME() AS name")).recordset[0]?.name ?? "");
  return {
    mode: request.mode,
    dryRun: request.dryRun,
    purgeUnreferenced: request.purgeUnreferenced,
    databaseName,
    plans: plans.map((plan) => {
      const action = resolveCommercialCatalogSeedAction({
        plan,
        mode: request.mode,
        purgeUnreferenced: request.purgeUnreferenced,
      });
      return {
        ...plan,
        action,
        status: "planned" as const,
      };
    }),
  };
};

export const applyCommercialCatalogSeed = async (
  request: CommercialCatalogSeedRequest,
): Promise<CommercialCatalogSeedReport> => {
  assertCommercialCatalogPurgeAllowed({
    mode: request.mode,
    purgeUnreferenced: request.purgeUnreferenced,
    nodeEnv: process.env.NODE_ENV,
  });
  const connectedDatabase = String(
    (await getPool().request().query("SELECT DB_NAME() AS name")).recordset[0]?.name ?? "",
  );
  if (
    /^din_test_/i.test(connectedDatabase) &&
    request.allowEphemeralDatabase !== true
  ) {
    throw new CommercialCatalogSeedError(
      "Refusing commercial catalog seed against an ephemeral din_test database. Use the authorized local database or the integration test harness.",
    );
  }
  if (request.dryRun) {
    return inspectCommercialCatalogSeed(request);
  }

  await ensurePublicOffers();
  const before = await snapshotPlans();
  const results: CommercialCatalogSeedPlanResult[] = [];
  for (const plan of before) {
    const action = resolveCommercialCatalogSeedAction({
      plan,
      mode: request.mode,
      purgeUnreferenced: request.purgeUnreferenced,
    });
    if (action === "upsert-public") {
      results.push({ ...plan, action, status: "applied" });
      continue;
    }
    const status = await applyAction(plan, action);
    results.push({ ...plan, action, status });
  }
  const databaseName = String((await getPool().request().query("SELECT DB_NAME() AS name")).recordset[0]?.name ?? "");
  return {
    mode: request.mode,
    dryRun: false,
    purgeUnreferenced: request.purgeUnreferenced,
    databaseName,
    plans: results,
  };
};
