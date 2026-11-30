import type { PlatformCompanyStatus } from "./platform-company";

export interface PlatformCompanyLookup {
  id: string;
  name: string;
  status: PlatformCompanyStatus | string;
}