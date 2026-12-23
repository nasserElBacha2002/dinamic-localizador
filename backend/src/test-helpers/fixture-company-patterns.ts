/**
 * DIN-577 — company-name prefixes created by integration fixtures.
 * One list feeds the ephemeral sweep, the post-run leftover check, the
 * historical cleanup, and the static coverage test.
 *
 * High-confidence prefixes are the names that leaked into dinamic_attendance
 * before DIN-462 (plus Isolation Test Co, already handled by the junk script).
 * The wider list is every prefix integration tests still create, so a new
 * fixture name fails the coverage check until it is added here.
 */

/** Names observed in the dev database before ephemeral isolation. */
export const HIGH_CONFIDENCE_FIXTURE_COMPANY_PREFIXES = [
  "Backfill Co ",
  "Billing Policy Co ",
  "Billing Sub Co ",
  "Cat Co A ",
  "Cat Co B ",
  "Default LZ Co ",
  "Exemption Repo Co ",
  "Integration Test Co ",
  "Isolation Test Co",
  "LZ Conc A ",
  "LZ Conc B ",
  "Seat Quota Co ",
  "Zones Corr ",
] as const;

/**
 * Every static prefix an integration test uses when it inserts a company.
 * Trailing space means "prefix plus a generated suffix".
 */
export const FIXTURE_COMPANY_NAME_PREFIXES = [
  "4d-dup-key-",
  "Absence Cal ",
  "Absence Phase0 ",
  "Absence Settings Co ",
  "Actor Demote ",
  "Admin Alert Absence ",
  "Admin Alert Recon ",
  "AdminAlertCtx ",
  "Alert HTTP A ",
  "Alert HTTP B ",
  "Alert Outbox ",
  "Att SQL ",
  "Backfill Co ",
  "Balance Ledger ",
  "Balance Override ",
  "Billing Policy Co ",
  "Billing Sub Co ",
  "Canonical Only Co",
  "Cat Atomic ",
  "Cat Co A ",
  "Cat Co B ",
  "Comm sec A ",
  "Comm sec B ",
  "Cat HTTP A ",
  "Cat HTTP B ",
  "Cat Seed ",
  "Cat Sort ",
  "Cat Trig A ",
  "Cat Trig B ",
  "Charge Phase1 ",
  "Default LZ Co ",
  "Disabled mode ",
  "Draft CAS ",
  "Duplicate Co",
  "DynAdminAlert ",
  "Email Race ",
  "Emp Ops HTTP A ",
  "Emp Ops HTTP B ",
  "Exemption Repo Co ",
  "Exempt race ",
  "Ext quota ",
  "Finite ",
  "Hist Cleanup ",
  "Hist Rank ",
  "Hist Seed ",
  "Hist Teams ",
  "Idempotent ",
  "Integration Test Co ",
  "Isolation Test Co",
  "LZ Accent ",
  "LZ Conc A ",
  "LZ Conc B ",
  "LZ Cross A ",
  "LZ Cross B ",
  "LZ Hist ",
  "LZ Idempotent ",
  "LZ IDOR A ",
  "LZ IDOR B ",
  "LZ Incomplete Catalog ",
  "LZ Once ",
  "LZ Perm ",
  "LZ Svc ",
  "LZ Tenant A ",
  "LZ Tenant B ",
  "DIN465 E2E ",
  "MigUp ",
  "MigHist ",
  "Mode flip ",
  "Last Owner Concurrent ",
  "Lean DTO HTTP ",
  "Legacy Only Co",
  "Lifecycle ",
  "Lifecycle Iso ",
  "No contract ",
  "OM Access ",
  "OM Perms A ",
  "OM Perms B ",
  "Obs Filter Co A ",
  "Obs Filter Co B ",
  "Obs HTTP Co ",
  "Obs idem ",
  "Ops reg ",
  "Ops reg exempt ",
  "Op list filter ",
  "Phase0A ",
  "Phase0ACorr ",
  "Phase1Tenant ",
  "Phase2Audit ",
  "Profile Rollback ",
  "Profile Txn A ",
  "Profile Txn B ",
  "Purge Eq ",
  "Rec Affinity ",
  "Rec Cancelled ",
  "Rec Effective ",
  "Rec Elig ",
  "Rec FutureHist ",
  "Rec HTTP A ",
  "Rec HTTP B ",
  "Rec Loc ",
  "Rec Svc ",
  "Replacement FK A ",
  "Replacement FK B ",
  "Retention Outbox Admin ",
  "Role Caps Isolation Co",
  "Seat Quota Co ",
  "Self Profile ",
  "Settings Test Co",
  "Shift Audit Co ",
  "Stats HTTP ",
  "Stats SQL ",
  "Svc Empty ",
  "Svc List A ",
  "Svc List B ",
  "Svc Name Uniq ",
  "SysLogs Co ",
  "Team Below ",
  "Team Exist ",
  "Team HTTP A ",
  "Team HTTP B ",
  "Team Inact ",
  "Team Insuf ",
  "Team Prune ",
  "Team Rec ",
  "Threshold ",
  "Tolerance provenance ",
  "Zone Geo CK ",
  "Zone Geo Force Conc ",
  "Zone Geo Force Fail ",
  "Zone Geo Force Stale ",
  "Zone Geo Hist ",
  "Zone Geo Inv ",
  "Zone Geo Manual ",
  "Zone Geo Stale ",
  "Zone HTTP A ",
  "Zone HTTP B ",
  "Zones Bulk ",
  "Zones Corr ",
  "Zones Dup ",
  "Zones Err ",
  "Zones XA ",
  "Zones XB ",
] as const;

export const TEST_FIXTURE_EMAIL_DOMAINS = ["@test.local", "@integration.test"] as const;

/**
 * example.com addresses created by database-integrity-phase2.integration.test.ts.
 * Only these local parts, each followed by a UUID. Other example.com mail stays real.
 */
const PHASE2_EXAMPLE_FIXTURE_LOCAL_PARTS = [
  "phase2.reviewer",
  "phase2.member.fail",
  "phase2.member",
  "phase2.sole.owner",
  "phase2.accept.fail",
  "phase2.accept",
  "phase2.already.fail",
  "phase2.already",
  "phase2.decline.fail",
  "phase2.decline",
] as const;

const PHASE2_EXAMPLE_FIXTURE_EMAIL = new RegExp(
  `^(?:${PHASE2_EXAMPLE_FIXTURE_LOCAL_PARTS.map((localPart) => localPart.replace(/\./g, "\\.")).join("|")})\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@example\\.com$`,
);

/**
 * Suffix from `Date.now()-${Math.random().toString(36).slice(2, 8)}`,
 * used by Phase1Tenant and Phase2Audit (and the same helper shape elsewhere).
 */
const GENERATED_FIXTURE_SUFFIX = /^\d+-[0-9a-z]{6}$/;

/** Catalog plans created by billing integration fixtures (plan_code is stored upper-case). */
export const TEST_FIXTURE_PLAN_CODE_PREFIX = "COMM-";

export const isHighConfidenceFixtureCompanyName = (companyName: string): boolean =>
  HIGH_CONFIDENCE_FIXTURE_COMPANY_PREFIXES.some((prefix) => companyName.startsWith(prefix));

export const isFixtureCompanyName = (companyName: string): boolean =>
  FIXTURE_COMPANY_NAME_PREFIXES.some((prefix) => companyName.startsWith(prefix));

export const isTestFixtureEmail = (email: string): boolean => {
  const normalized = email.trim().toLowerCase();
  if (TEST_FIXTURE_EMAIL_DOMAINS.some((domain) => normalized.endsWith(domain))) {
    return true;
  }
  return PHASE2_EXAMPLE_FIXTURE_EMAIL.test(normalized);
};

/** Name is `<registered prefix><digits>-<6 base36 chars>` and nothing else. */
export const matchesGeneratedFixtureCompanyName = (companyName: string): boolean => {
  const name = companyName.trim();
  return FIXTURE_COMPANY_NAME_PREFIXES.some((prefix) => {
    if (!name.startsWith(prefix)) {
      return false;
    }
    return GENERATED_FIXTURE_SUFFIX.test(name.slice(prefix.length));
  });
};

export type FixtureCompanyAudience = {
  memberEmails: string[];
  invitationEmails: string[];
};

export type FixtureCompanyDisposition = {
  delete: boolean;
  suspicious: boolean;
  reason: string;
};

/**
 * Historical cleanup only. Ephemeral sweeps delete every prefix match.
 * A company with a non-test-domain member or invitation is never deleted.
 * A generated fixture name with no members and no invitations is deletable.
 * A shorter prefix with an empty audience stays suspicious, so a real company
 * that only shares the prefix is not removed.
 */
export const classifyFixtureCompanyForHistoricalCleanup = (
  companyName: string,
  audience: FixtureCompanyAudience,
): FixtureCompanyDisposition => {
  const emails = [...audience.memberEmails, ...audience.invitationEmails]
    .map((email) => email.trim())
    .filter(Boolean);
  const foreign = emails.filter((email) => !isTestFixtureEmail(email));
  if (foreign.length > 0) {
    return {
      delete: false,
      suspicious: true,
      reason: `non-test-domain audience: ${foreign.join(", ")}`,
    };
  }
  if (isHighConfidenceFixtureCompanyName(companyName)) {
    return {
      delete: true,
      suspicious: false,
      reason: "high-confidence fixture prefix",
    };
  }
  if (emails.length === 0) {
    if (matchesGeneratedFixtureCompanyName(companyName)) {
      return {
        delete: true,
        suspicious: false,
        reason: "generated fixture name with no members or invitations",
      };
    }
    return {
      delete: false,
      suspicious: true,
      reason: "prefix match has no test-domain member or invitation",
    };
  }
  return {
    delete: true,
    suspicious: false,
    reason: "fixture prefix with only test-domain audience",
  };
};

const escapeSqlLiteral = (value: string): string => value.replace(/'/g, "''");

const escapeLikePattern = (value: string): string =>
  value.replace(/!/g, "!!").replace(/%/g, "!%").replace(/_/g, "!_").replace(/\[/g, "![");

/** SQL boolean expression. `columnSql` must be a trusted column reference such as `c.name`. */
export const fixtureCompanyNameSqlPredicate = (columnSql: string): string =>
  FIXTURE_COMPANY_NAME_PREFIXES.map((prefix) => {
    const pattern = escapeSqlLiteral(`${escapeLikePattern(prefix)}%`);
    return `${columnSql} LIKE N'${pattern}' ESCAPE N'!'`;
  }).join("\n         OR ");

const templatePrefix = (body: string): string => {
  const cut = body.indexOf("${");
  return cut === -1 ? body : body.slice(0, cut);
};

const addPrefix = (prefixes: Set<string>, value: string | undefined): void => {
  if (!value) return;
  const prefix = templatePrefix(value);
  if (prefix.trim().length === 0) return;
  prefixes.add(prefix);
};

/**
 * Static scan of one integration test source file.
 * Recognizes company names passed to the platform fixture helpers, SQL
 * `INSERT INTO companies`, and `.input("name", …)` bound to that insert.
 */
export const extractFixtureCompanyPrefixesFromSource = (source: string): string[] => {
  const prefixes = new Set<string>();
  const functions = new Map<string, string>();
  const constants = new Map<string, string>();

  const functionPattern =
    /const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:\([^)]*\)|[A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*string\s*)?=>\s*`([^`]*)`/g;
  for (const match of source.matchAll(functionPattern)) {
    functions.set(match[1], templatePrefix(match[2]));
  }

  const constPattern =
    /const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:`([^`]*)`|([A-Za-z_][A-Za-z0-9_]*)\s*\()/g;
  for (const match of source.matchAll(constPattern)) {
    if (match[2] !== undefined) {
      constants.set(match[1], templatePrefix(match[2]));
      continue;
    }
    const called = match[3];
    if (called && functions.has(called)) {
      constants.set(match[1], functions.get(called) ?? "");
    }
  }

  const resolveIdentifier = (name: string): string | undefined =>
    constants.get(name) ?? functions.get(name);

  const factoryPattern =
    /(?:createPlatformCompanyFixture|companyRepository\.create|platformCompanyService\.createCompany)\(\s*\{/g;
  for (const match of source.matchAll(factoryPattern)) {
    const chunk = source.slice(match.index ?? 0, (match.index ?? 0) + 900);
    const nameIndex = chunk.indexOf("name:");
    if (nameIndex < 0) continue;
    const head = chunk.slice(nameIndex);
    const template = /^name:\s*`([^`]*)`/.exec(head);
    if (template) {
      addPrefix(prefixes, template[1]);
      continue;
    }
    const call = /^name:\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(head);
    if (call) {
      addPrefix(prefixes, resolveIdentifier(call[1]));
      continue;
    }
    const literal = /^name:\s*(?:"([^"]*)"|'([^']*)')/.exec(head);
    if (literal) {
      addPrefix(prefixes, literal[1] ?? literal[2]);
      continue;
    }
    const ident = /^name:\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(head);
    if (ident) {
      addPrefix(prefixes, resolveIdentifier(ident[1]));
    }
  }

  const insertPattern = /INSERT INTO (?:dbo\.)?companies\b/g;
  for (const match of source.matchAll(insertPattern)) {
    const start = match.index ?? 0;
    const before = source.slice(Math.max(0, start - 1800), start);
    const after = source.slice(start, start + 700);
    const literal = /VALUES\s*\(\s*N?'([^']*)'/.exec(after);
    if (literal) {
      addPrefix(prefixes, literal[1]);
    }
    const inputPattern =
      /\.input\(\s*["']name["']\s*,[\s\S]{0,180}?,\s*(?:`([^`]*)`|"([^"]*)"|'([^']*)'|([A-Za-z_][A-Za-z0-9_]*))\s*\)/g;
    let lastInput: RegExpExecArray | null = null;
    for (const input of before.matchAll(inputPattern)) {
      lastInput = input;
    }
    if (lastInput) {
      const raw = lastInput[1] ?? lastInput[2] ?? lastInput[3];
      if (raw !== undefined) {
        addPrefix(prefixes, raw);
      } else if (lastInput[4]) {
        addPrefix(prefixes, resolveIdentifier(lastInput[4]));
      }
    }
    const entries = /Object\.entries\(\s*\{([\s\S]{0,500}?)\}\s*\)/.exec(before);
    if (entries) {
      for (const key of entries[1].matchAll(/["']([^"']+)["']\s*:/g)) {
        addPrefix(prefixes, key[1]);
      }
    }
  }

  if (source.includes("INSERT INTO companies") || source.includes("INSERT INTO dbo.companies")) {
    const callSite =
      /(?:insertCompany|createCompany)\(\s*`([^`]*)`/g;
    for (const match of source.matchAll(callSite)) {
      addPrefix(prefixes, match[1]);
    }
  }

  return [...prefixes].sort((a, b) => a.localeCompare(b));
};

export const isCompanyPrefixCoveredBySweep = (prefix: string): boolean =>
  FIXTURE_COMPANY_NAME_PREFIXES.some(
    (allowed) => prefix === allowed || prefix.startsWith(allowed),
  );
