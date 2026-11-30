/** Escape user input for SQL Server LIKE with ESCAPE not set (bracket escapes). */
export function escapeSqlServerLikeLiteral(raw: string): string {
  return raw.replace(/\[/g, "[[]").replace(/%/g, "[%]").replace(/_/g, "[_]");
}

/**
 * Truncate raw search text so `%${escaped}%` fits within `maxEscapedLength` (pattern without outer wildcards).
 */
export function trimRawForSqlLikeContains(raw: string, maxEscapedLength = 200): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  let limit = Math.min(trimmed.length, 200);
  while (limit > 0) {
    const candidate = trimmed.slice(0, limit);
    if (escapeSqlServerLikeLiteral(candidate).length <= maxEscapedLength) {
      return candidate;
    }
    limit -= 1;
  }
  return "";
}

export function buildSqlLikeContainsPattern(raw: string, maxEscapedLength = 200): string {
  const safe = trimRawForSqlLikeContains(raw, maxEscapedLength);
  if (!safe) {
    return "%";
  }
  return `%${escapeSqlServerLikeLiteral(safe)}%`;
}