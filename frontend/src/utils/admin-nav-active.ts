import type { AdminNavItem } from "./company-modules";

export function isAdminNavItemActive(pathname: string, item: AdminNavItem): boolean {
  if (item.path === "/") {
    return pathname === "/";
  }

  if (pathname === item.path || pathname.startsWith(`${item.path}/`)) {
    const excluded = item.activePathExcludePrefixes ?? [];
    if (excluded.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      return false;
    }
    return true;
  }

  const prefixes = item.activePathPrefixes ?? [];
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}