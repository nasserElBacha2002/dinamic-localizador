import { config } from "dotenv";
import { connectDatabase, closeDatabase, getPool } from "../database/connection";
import {
  COMMERCIAL_CATALOG_SEED_CONFIRM_LOCAL,
  COMMERCIAL_CATALOG_SEED_CONFIRM_PRODUCTION,
  COMMERCIAL_CATALOG_SEED_PURGE_CONFIRM,
} from "../constants/billing-public-offer";
import { publicCommercialCatalogService } from "../services/billing/public-commercial-catalog.service";
import {
  applyCommercialCatalogSeed,
  inspectCommercialCatalogSeed,
} from "../services/billing/billing-commercial-catalog.seed";
import {
  CommercialCatalogSeedError,
  type CommercialCatalogSeedMode,
} from "../services/billing/billing-commercial-catalog-seed-plan";

config();

const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

const argValue = (name: string): string | undefined => {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) {
    return inline.slice(prefix.length);
  }
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) {
    return process.argv[index + 1];
  }
  return undefined;
};

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const main = async (): Promise<void> => {
  const target = argValue("target") ?? (hasFlag("target") ? undefined : "local");
  const mode: CommercialCatalogSeedMode = target === "production" ? "production" : "local";
  if (target !== "local" && target !== "production") {
    fail("Uso: --target local|production");
  }
  const purgeUnreferenced = hasFlag("purge-unreferenced");
  const apply = hasFlag("apply") && !hasFlag("dry-run");
  const confirm = process.env.BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM?.trim() ?? "";
  const purgeConfirm = process.env.BILLING_COMMERCIAL_CATALOG_SEED_PURGE?.trim() ?? "";

  if (mode === "production" && purgeUnreferenced) {
    fail("COMMERCIAL_CATALOG_PURGE_FORBIDDEN_IN_PRODUCTION");
  }
  if (process.env.NODE_ENV === "production" && purgeUnreferenced) {
    fail("COMMERCIAL_CATALOG_PURGE_FORBIDDEN_IN_PRODUCTION");
  }
  if (apply && mode === "local" && process.env.NODE_ENV === "production") {
    fail("Refusing local commercial catalog seed when NODE_ENV=production.");
  }
  if (apply && mode === "local" && confirm !== COMMERCIAL_CATALOG_SEED_CONFIRM_LOCAL) {
    fail(`Refusing local apply. Set BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=${COMMERCIAL_CATALOG_SEED_CONFIRM_LOCAL}`);
  }
  if (apply && mode === "production" && confirm !== COMMERCIAL_CATALOG_SEED_CONFIRM_PRODUCTION) {
    fail(
      `Refusing production apply. Set BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=${COMMERCIAL_CATALOG_SEED_CONFIRM_PRODUCTION}`,
    );
  }
  if (apply && purgeUnreferenced && purgeConfirm !== COMMERCIAL_CATALOG_SEED_PURGE_CONFIRM) {
    fail(`Refusing local purge. Set BILLING_COMMERCIAL_CATALOG_SEED_PURGE=${COMMERCIAL_CATALOG_SEED_PURGE_CONFIRM}`);
  }
  if (apply && mode === "production" && process.env.NODE_ENV !== "production") {
    fail("Refusing production seed unless NODE_ENV=production. This command is prepared for a future authorized deploy and was not executed.");
  }

  await connectDatabase();
  try {
    const identity = await getPool().request().query(`
      SELECT DB_NAME() AS database_name, @@SERVERNAME AS server_name
    `);
    const row = identity.recordset[0] as { database_name?: string; server_name?: string };
    console.log(
      JSON.stringify(
        {
          phase: "before",
          target: mode,
          dryRun: !apply,
          purgeUnreferenced,
          databaseName: row.database_name ?? null,
          serverName: row.server_name ?? null,
          note: "No emails are sent. Public registration and simulated checkout are not changed.",
        },
        null,
        2,
      ),
    );

    const request = { mode, dryRun: !apply, purgeUnreferenced };
    const preview = await inspectCommercialCatalogSeed(request);
    console.log(JSON.stringify({ phase: "plan", ...preview }, null, 2));

    if (!apply) {
      return;
    }

    const applied = await applyCommercialCatalogSeed(request);
    const catalog = await publicCommercialCatalogService.getPublicCatalog();
    console.log(
      JSON.stringify(
        {
          phase: "after",
          applied,
          publicCatalog: catalog.plans.map((plan) => ({
            planCode: plan.planCode,
            displayName: plan.displayName,
            offerKind: plan.offerKind,
            sortOrder: plan.sortOrder,
            trialLimits: plan.trialLimits,
            tierCount: plan.tiers.length,
            priceAmounts: plan.tiers.flatMap((tier) => tier.priceOptions.map((price) => price.amount)),
          })),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    if (error instanceof CommercialCatalogSeedError) {
      fail(error.message);
    }
    throw error;
  } finally {
    await closeDatabase();
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
