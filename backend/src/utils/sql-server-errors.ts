import { AppError } from "../errors/app-error";

export const isDuplicateKeyError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const maybeSqlError = error as { number?: number; originalError?: { number?: number } };

  return (
    maybeSqlError.number === 2601 ||
    maybeSqlError.number === 2627 ||
    maybeSqlError.originalError?.number === 2601 ||
    maybeSqlError.originalError?.number === 2627
  );
};

const SQL_DEADLOCK_NUMBER = 1205;
const SQL_LOCK_TIMEOUT_NUMBER = 1222;

const sqlErrorNumber = (error: Record<string, unknown>): number | undefined => {
  if (typeof error.number === "number") {
    return error.number;
  }
  const original = error.originalError;
  if (typeof original === "object" && original !== null) {
    const nested = original as Record<string, unknown>;
    if (typeof nested.number === "number") {
      return nested.number;
    }
    const info = nested.info;
    if (typeof info === "object" && info !== null && typeof (info as { number?: number }).number === "number") {
      return (info as { number: number }).number;
    }
  }
  const preceding = error.precedingErrors;
  if (Array.isArray(preceding)) {
    for (const entry of preceding) {
      if (typeof entry === "object" && entry !== null) {
        const n = sqlErrorNumber(entry as Record<string, unknown>);
        if (n === SQL_DEADLOCK_NUMBER) {
          return SQL_DEADLOCK_NUMBER;
        }
      }
    }
  }
  return undefined;
};

const collectSqlErrorRecords = (error: unknown): Record<string, unknown>[] => {
  if (typeof error !== "object" || error === null) {
    return [];
  }
  const root = error as Record<string, unknown>;
  const records: Record<string, unknown>[] = [root];
  const original = root.originalError;
  if (typeof original === "object" && original !== null) {
    records.push(original as Record<string, unknown>);
  }
  const cause = root.cause;
  if (typeof cause === "object" && cause !== null) {
    records.push(cause as Record<string, unknown>);
  }
  const preceding = root.precedingErrors;
  if (Array.isArray(preceding)) {
    for (const entry of preceding) {
      if (typeof entry === "object" && entry !== null) {
        records.push(entry as Record<string, unknown>);
      }
    }
  }
  const errors = root.errors;
  if (Array.isArray(errors)) {
    for (const entry of errors) {
      if (typeof entry === "object" && entry !== null) {
        records.push(entry as Record<string, unknown>);
      }
    }
  }
  return records;
};

const matchesSqlNumber = (records: Record<string, unknown>[], number: number): boolean =>
  records.some((record) => sqlErrorNumber(record) === number);

const messageIndicatesSqlIssue = (records: Record<string, unknown>[], token: string): boolean =>
  records.some((record) => String(record.message ?? "").toLowerCase().includes(token));

export const isSqlDeadlockError = (error: unknown): boolean => {
  const records = collectSqlErrorRecords(error);
  if (records.length === 0) {
    return false;
  }
  if (matchesSqlNumber(records, SQL_DEADLOCK_NUMBER)) {
    return true;
  }
  if (messageIndicatesSqlIssue(records, "deadlock")) {
    return true;
  }
  const code = String((error as { code?: string }).code ?? "");
  return code === "EREQUEST" && messageIndicatesSqlIssue(records, "deadlock");
};

export const isSqlLockTimeoutError = (error: unknown): boolean => {
  const records = collectSqlErrorRecords(error);
  if (records.length === 0) {
    return false;
  }
  if (matchesSqlNumber(records, SQL_LOCK_TIMEOUT_NUMBER)) {
    return true;
  }
  return messageIndicatesSqlIssue(records, "lock request time out");
};

export const isSqlTransientConcurrencyError = (error: unknown): boolean => {
  if (isSqlDeadlockError(error) || isSqlLockTimeoutError(error)) {
    return true;
  }
  if (error instanceof AppError) {
    return (
      error.code === "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT" ||
      error.code === "BILLING_FINANCIAL_OBLIGATION_LOCK_TIMEOUT"
    );
  }
  return false;
};

/** Extracts SQL Server unique index / constraint name from a duplicate-key error message when present. */
export const getDuplicateKeyConstraint = (error: unknown): string | null => {
  if (!isDuplicateKeyError(error) || typeof error !== "object" || error === null) {
    return null;
  }

  const message = String(
    (error as { message?: string }).message ??
      (error as { originalError?: { message?: string } }).originalError?.message ??
      "",
  );

  const match =
    message.match(/unique index '([^']+)'/i) ??
    message.match(/constraint '([^']+)'/i) ??
    message.match(/duplicate key.*?['`]([^'`]+)['`]/i);

  return match?.[1] ?? null;
};

const duplicateKeyMessage = (error: unknown): string => {
  if (typeof error !== "object" || error === null) {
    return String(error);
  }
  return String(
    (error as { message?: string }).message ??
      (error as { originalError?: { message?: string } }).originalError?.message ??
      "",
  );
};

/**
 * True when `error` is a SQL Server duplicate-key (2601/2627) for the given
 * unique index / constraint name — exact name only (no prefix/substring).
 *
 * When the constraint name cannot be parsed, falls back to a quoted-identifier
 * search in the message (`'Name'` / `` `Name` ``) so `UQ_test` does not match
 * `UQ_test_archived`.
 */
export const matchesDuplicateKeyConstraint = (
  error: unknown,
  constraintName: string,
): boolean => {
  if (!constraintName || !isDuplicateKeyError(error)) {
    return false;
  }

  const extracted = getDuplicateKeyConstraint(error);
  if (extracted) {
    return extracted === constraintName;
  }

  const message = duplicateKeyMessage(error);
  return message.includes(`'${constraintName}'`) || message.includes(`\`${constraintName}\``);
};
