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
import type { AbsenceRequestWithRelations, AbsenceType } from "../src/types/absence";
import type { CompanyWorkCalendar } from "../src/types/absence-calendar";
import type { AttendanceRecord, Employee, OperationEmployeeAssignment } from "../src/types/domain";
import type { WorkTeamDetail } from "../src/types/work-team";
import {
  toAbsenceTypeListItem,
  toDefaultAbsenceCalendarListItem,
} from "../src/controllers/lean-list-dto/absence-list-projections";
import { DEFAULT_GENERIC_LOCATION_ZONE_SEEDS } from "../src/constants/default-location-zones";
import {
  toClientListItem,
  toCompanyModuleListItem,
  toEmployeeCategoryListItem,
  toLocationZoneOptionItem,
} from "../src/controllers/lean-list-dto/list-projections";
import type { CompanyLocationZoneView } from "../src/types/location-zone";
import {
  toAbsenceRequestListLeanItem,
  toOperationAttendanceSummaryListResponse,
  toOperationEmployeeAssignmentListItem,
  toWorkTeamDetailListItem,
  type AttendanceSummaryServicePayload,
} from "../src/controllers/lean-list-dto/operational-list-projections";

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

const calendarFull = {
  data: {
    id: "cal",
    companyId: "co",
    name: "Calendario laboral Argentina",
    isDefault: true,
    timezone: "America/Argentina/Buenos_Aires",
    isActive: true,
    version: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    weekdays: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      id: `w-${dayOfWeek}`,
      companyId: "co",
      calendarId: "cal",
      dayOfWeek,
      isWorkingDay: dayOfWeek > 0 && dayOfWeek < 6,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    })),
  } satisfies CompanyWorkCalendar,
};
line("C-03 default", calendarFull, {
  data: toDefaultAbsenceCalendarListItem(calendarFull.data),
});

for (const count of [5, 8, 12] as const) {
  const typesFull = {
    data: Array.from({ length: count }, (_, index): AbsenceType => ({
      id: `type-${index}`,
      code: index % 2 === 0 ? "VACATION" : "SICK_LEAVE",
      name: `Tipo ${index}`,
      description: "Descripción del tipo",
      requiresApproval: true,
      requiresAttachment: false,
      attachmentPolicy: "OPTIONAL",
      deductsBalance: true,
      allowsHalfDay: true,
      dayCountingMode: "BUSINESS_DAYS",
      calendarId: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    })),
  };
  line(`C-04 n=${count}`, typesFull, {
    data: typesFull.data.map(toAbsenceTypeListItem),
  });
}

const balanceRow = (index: number) => ({
  absenceType: {
    id: `type-${index}`,
    code: "VACATION",
    name: "Vacaciones",
    deductsBalance: true,
  },
  year: 2026,
  assignedDays: 14,
  approvedDays: 2 + index,
  pendingDays: 1,
  rejectedDays: 0,
  cancelledDays: 0,
  grantedDays: 14,
  reservedDays: 1,
  consumedDays: 2 + index,
  availableDays: 11 - index,
  projectedAvailableDays: 10 - index,
  notes: null,
  version: 1 + index,
});

const balancesGetScenario = { data: [balanceRow(0), balanceRow(1), balanceRow(2)] };
line("C-12 GET legacy (pending zero savings)", balancesGetScenario, balancesGetScenario);
const balancesPutScenario = { data: balanceRow(0) };
line("C-12 PUT legacy (pending zero savings)", balancesPutScenario, balancesPutScenario);

const employeeFixture = (index: number): Employee => ({
  id: `emp-${index}`,
  companyId: "co",
  name: `Colaborador ${index}`,
  documentNumber: `30${String(index).padStart(8, "0")}`,
  phoneNumber: `+54911${String(70000000 + index)}`,
  employeeType: "fijo",
  categoryId: null,
  category: null,
  locationZoneId: null,
  locationZone: null,
  active: true,
  lastWorkedAt: "2026-03-01T12:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
});

const attendanceFixture = (index: number): AttendanceRecord => ({
  id: `att-${index}`,
  operationId: "op-1",
  employeeId: `emp-${index}`,
  employeeWorkdayId: `ewd-${index}`,
  receivedLatitude: -34.6,
  receivedLongitude: -58.4,
  distanceMeters: 42,
  validationStatus: "VALID",
  locationStatus: "INSIDE_GEOFENCE",
  punctualityStatus: "ON_TIME",
  sourceMessageSid: "SMXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  validationReason: null,
  reviewedBy: null,
  reviewedAt: null,
  reviewReason: null,
  receivedAt: "2026-03-10T11:58:00.000Z",
  checkoutAt: "2026-03-10T18:05:00.000Z",
  checkoutLatitude: -34.6,
  checkoutLongitude: -58.4,
  checkoutDistanceMeters: 44,
  checkoutStatus: "CHECKOUT_VALID",
  checkoutReviewReason: null,
  earlyDepartureMinutes: null,
  extraWorkedMinutes: 5,
  checkoutMessageSid: "SMYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY",
  arrivalSource: "WHATSAPP",
  checkoutSource: "WHATSAPP",
  arrivalRegisteredBy: null,
  arrivalRegisteredAt: null,
  checkoutRegisteredBy: null,
  checkoutRegisteredAt: null,
  isSimulation: false,
  simulationSessionId: null,
  createdAt: "2026-03-10T11:58:00.000Z",
});

for (const count of [5, 15, 30] as const) {
  const fullSummary: AttendanceSummaryServicePayload = {
    operation: {
      id: "op-1",
      serviceId: "svc-1",
      operationKind: "ONE_TIME",
      scheduledStart: "2026-03-10T08:00:00.000Z",
      scheduledEnd: "2026-03-10T17:00:00.000Z",
      status: "SCHEDULED",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      service: {
        id: "svc-1",
        name: "Servicio Centro",
        address: "Av. Corrientes 1000",
        active: true,
      },
    },
    operationWorkdayId: "owd-1",
    workDate: "2026-03-10",
    summary: {
      assigned: count,
      checkedIn: count - 1,
      valid: count - 2,
      pendingReview: 1,
      rejected: 0,
      withoutCheckIn: 1,
      confirmedEmployees: count - 1,
      pendingConfirmationEmployees: 1,
      unavailableEmployees: 0,
    },
    employees: Array.from({ length: count }, (_, index) => ({
      assignmentId: `asn-${index}`,
      employee: employeeFixture(index),
      attendance: index % 4 === 0 ? null : attendanceFixture(index),
      operationalStatus: index % 3 === 0 ? "VALID" : "NO_CHECK_IN",
      confirmationStatus: "CONFIRMED",
      confirmedAt: "2026-03-09T10:00:00.000Z",
      unavailableAt: null,
      expectationStatus: null,
      absenceRequestId: null,
      employeeWorkdayId: `ewd-${index}`,
      absenceBadges: [],
    })),
    meta: { page: 1, limit: count, total: count, totalPages: 1 },
  };
  const fullWire = { data: fullSummary };
  const leanWire = { data: toOperationAttendanceSummaryListResponse(fullSummary) };
  line(`C-02 page limit=${count}`, fullWire, leanWire);
}

for (const count of [3, 8, 20] as const) {
  const assignmentsFull = {
    data: Array.from({ length: count }, (_, index): OperationEmployeeAssignment => ({
      id: `asn-${index}`,
      companyId: "co",
      operationId: "op-1",
      employeeId: `emp-${index}`,
      operationShiftId: index % 2 === 0 ? null : `shift-${index}`,
      validFrom: "2026-03-10",
      validUntil: index % 5 === 0 ? null : "2026-03-10",
      assignedAt: "2026-03-01T10:00:00.000Z",
      createdAt: "2026-03-01T10:00:00.000Z",
      updatedAt: "2026-03-02T10:00:00.000Z",
      confirmationStatus: "CONFIRMED",
      confirmedAt: "2026-03-09T08:00:00.000Z",
      unavailableAt: null,
      cancelledAt: null,
      lifecycleState: "CURRENT",
      assignmentOrigin: index % 3 === 0 ? "WORK_TEAM" : "MANUAL",
      sourceAssignmentBatchId: null,
      sourceWorkTeamId: index % 3 === 0 ? "team-1" : null,
      sourceWorkTeamName: index % 3 === 0 ? "Equipo Norte" : null,
      employee: employeeFixture(index),
    })),
  };
  line(`C-06 n=${count}`, assignmentsFull, {
    data: assignmentsFull.data.map(toOperationEmployeeAssignmentListItem),
  });
}

for (const members of [4, 12, 25] as const) {
  const teamFull: { data: WorkTeamDetail } = {
    data: {
      id: "team-1",
      companyId: "co",
      name: "Equipo Norte",
      normalizedName: "equipo norte",
      description: "Plantilla principal",
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-03-05T15:00:00.000Z",
      createdBy: "user-a",
      updatedBy: "user-b",
      memberCount: members,
      activeMemberCount: members,
      assignmentVersion: 2,
      members: Array.from({ length: members }, (_, index) => ({
        workTeamId: "team-1",
        employeeId: `emp-${index}`,
        createdAt: "2026-01-02T00:00:00.000Z",
        createdBy: "user-a",
        employee: employeeFixture(index),
      })),
    },
  };
  line(`C-07 members=${members}`, teamFull, { data: toWorkTeamDetailListItem(teamFull.data) });
}

for (const count of [10, 25, 50] as const) {
  const requestsFull = {
    data: Array.from({ length: count }, (_, index): AbsenceRequestWithRelations => ({
      id: `req-${index}`,
      employeeId: `emp-${index}`,
      absenceTypeId: `type-${index % 3}`,
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      startPeriod: "FULL_DAY",
      endPeriod: "FULL_DAY",
      totalDays: 3,
      reason: "Motivo detallado de la solicitud que no viaja en lista",
      status: "PENDING",
      requestedVia: "ADMIN_UI",
      sourceMessageSid: null,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewComment: null,
      cancelledAt: null,
      calculationMode: "BUSINESS_DAYS",
      calendarId: "cal-1",
      calendarTimezone: "America/Argentina/Buenos_Aires",
      calculationVersion: 2,
      calendarVersion: 1,
      calculationInputHash: "hash",
      reservationVersion: 1,
      yearAllocationsJson: null,
      attachmentPolicySnapshot: null,
      operationalImpactVersion: 1,
      createdAt: "2026-03-20T10:00:00.000Z",
      updatedAt: "2026-03-21T10:00:00.000Z",
      employee: {
        id: `emp-${index}`,
        name: `Colaborador ${index}`,
        phoneNumber: `+54911${String(70000000 + index)}`,
        active: true,
      },
      absenceType: {
        id: `type-${index % 3}`,
        code: index % 2 === 0 ? "VACATION" : "SICK_LEAVE",
        name: "Vacaciones",
      },
      reviewerName: null,
      affectedOperationsCount: index % 4,
    })),
    meta: { page: 1, limit: count, total: 120, totalPages: Math.ceil(120 / count) },
  };
  line(`C-14 page limit=${count}`, requestsFull, {
    data: requestsFull.data.map(toAbsenceRequestListLeanItem),
    meta: requestsFull.meta,
  });
}

const locationZoneSeedsFixture = (): CompanyLocationZoneView[] =>
  DEFAULT_GENERIC_LOCATION_ZONE_SEEDS.map((seed, index) => ({
    id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
    companyId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    associationId: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`,
    associationActive: true,
    globalIsActive: true,
    name: seed.name,
    normalizedName: seed.name.toLowerCase(),
    locality: seed.locality,
    normalizedLocality: seed.locality.toLowerCase(),
    centroidLatitude: -34.6,
    centroidLongitude: -58.4,
    geocodingStatus: "RESOLVED",
    geocodingSource: "AUTO",
    geocodedAt: "2026-01-01T12:00:00.000Z",
    geocodingLastError: null,
    isActive: true,
    createdAt: "2026-01-01T12:00:00.000Z",
    updatedAt: "2026-01-01T12:00:00.000Z",
    assignedEmployeesCount: 3,
  }));

const zonesFull = { data: locationZoneSeedsFixture() };
line("DIN-597 C-01 default list (76 zones)", zonesFull, {
  data: zonesFull.data.map(toLocationZoneOptionItem),
});

console.log(
  "DIN-597 HTTP request scenarios (mocked in frontend din-595-cache-metrics / useLocationZones.din-597):",
);
console.log("  formulario frío: 1x GET location-zones?view=options&includeInactive=true");
console.log("  ajustes frío: 1x GET location-zones?includeInactive=true (full DTO)");
console.log("  form + ajustes: 2 requests (una por variante de key)");
console.log("  reapertura con staleTime vigente: 0 requests adicionales por variante");

console.log("note: gzip_sim is zlib level 6, not nginx/production gzip_real");
console.log("note: C-12 lean projection pending — service DTO already matches consumer fields");