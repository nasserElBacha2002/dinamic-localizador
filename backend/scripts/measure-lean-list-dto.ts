/**
 * Reproducible payload sizes for DIN-596 lean list endpoints (fixture-based, no DB).
 *
 * Run: cd backend && npx tsx scripts/measure-lean-list-dto.ts
 */
import zlib from "node:zlib";
import { ALL_COMPANY_MODULE_KEYS } from "../src/constants/company-modules";
import type { CompanyModuleDto } from "../src/types/company";
import type { Client } from "../src/types/domain";
import type { EmployeeCategory } from "../src/types/employee-category";
import {
  toClientListItem,
  toCompanyModuleListItem,
  toEmployeeCategoryListItem,
} from "../src/controllers/lean-list-dto/list-projections";

const raw = (value: unknown) => Buffer.from(JSON.stringify(value)).length;
const gzipSim = (value: unknown) =>
  zlib.gzipSync(Buffer.from(JSON.stringify(value)), { level: 6 }).length;

const line = (label: string, before: unknown, after: unknown) => {
  console.log(
    [
      label,
      raw(before),
      gzipSim(before),
      raw(after),
      gzipSim(after),
      raw(before) - raw(after),
      gzipSim(before) - gzipSim(after),
    ].join("\t"),
  );
};

console.log("endpoint\tfull_raw_B\tfull_gzip_sim_B\tlean_raw_B\tlean_gzip_sim_B\traw_saved_B\tgzip_sim_saved_B");

const modulesFixture = (enabledPattern: boolean[]): CompanyModuleDto[] =>
  ALL_COMPANY_MODULE_KEYS.map((moduleKey, index) => ({
    companyId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    moduleKey,
    isEnabled: enabledPattern[index % enabledPattern.length] ?? true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  }));

for (const label of ["all-enabled", "mixed-enabled"] as const) {
  const pattern = label === "all-enabled" ? [true] : [true, false];
  const modulesFull = { data: modulesFixture(pattern) };
  line(`C-09 ${label}`, modulesFull, { data: modulesFull.data.map(toCompanyModuleListItem) });
}

const clientRow = (index: number): Client => ({
  id: `11111111-1111-4111-8111-1111111111${index}`,
  companyId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  name: `Cliente Prueba ${String.fromCharCode(65 + (index % 26))}-${index}`,
  isActive: index % 3 !== 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  createdBy: index % 2 === 0 ? "user-a" : null,
  updatedBy: index % 4 === 0 ? "user-b" : null,
});

for (const limit of [10, 30, 50]) {
  const total = 120;
  const clientsFull = {
    data: Array.from({ length: limit }, (_, index) => clientRow(index)),
    meta: {
      page: 2,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
  line(`C-15 page limit=${limit}`, clientsFull, {
    data: clientsFull.data.map(toClientListItem),
    meta: clientsFull.meta,
  });
}

for (const count of [6, 15, 30]) {
  const categoriesFull = {
    data: Array.from({ length: count }, (_, index): EmployeeCategory => ({
      id: `cat-${index}`,
      companyId: index < 2 ? null : "co",
      name: index < 2 ? (["Titular", "Operario"][index] as string) : `Cat ${index}`,
      normalizedName: `cat-${index}`,
      isSystem: index < 2,
      isActive: index % 5 !== 0,
      assignedEmployeesCount: index * 2,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    })),
  };
  line(`C-13 n=${count}`, categoriesFull, {
    data: categoriesFull.data.map(toEmployeeCategoryListItem),
  });
}

console.log("note: gzip_sim is zlib level 6, not nginx/production gzip_real");