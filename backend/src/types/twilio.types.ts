export type BotSessionState =
  | "WAITING_MENU_SELECTION"
  | "WAITING_LOCATION"
  | "WAITING_OPERATION_SELECTION"
  | "WAITING_CHECKOUT_LOCATION"
  | "WAITING_CHECKOUT_OPERATION_SELECTION"
  | "WAITING_ABSENCE_KIND_SELECTION"
  | "WAITING_ABSENCE_TYPE"
  | "WAITING_ABSENCE_START_DATE"
  | "WAITING_ABSENCE_END_DATE"
  | "WAITING_ABSENCE_REASON"
  | "WAITING_ABSENCE_CONFIRMATION"
  | "WAITING_ABSENCE_EDIT_REQUEST_SELECTION"
  | "WAITING_ABSENCE_EDIT_FIELD_MENU"
  | "WAITING_ABSENCE_EDIT_CONFIRMATION"
  | "WAITING_ABSENCE_OVERLAP_PROMPT"
  | "WAITING_CONFIRM_ATTENDANCE_SELECTION"
  | "WAITING_UNAVAILABILITY_SELECTION"
  | "WAITING_ATTENDANCE_CONFIRMATION_RESPONSE"
  | "WAITING_PAYROLL_RECEIPT_PERIOD"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED";

export type BotSessionIntent =
  | "MENU"
  | "CHECK_IN"
  | "CHECK_OUT"
  | "PAYROLL_RECEIPT"
  | "ABSENCE"
  | "CONFIRM_ATTENDANCE"
  | "REPORT_UNAVAILABILITY"
  | "ATTENDANCE_CONFIRMATION_RESPONSE";

export type BotSessionMenuOptionKey =
  | "check_in"
  | "checkout"
  | "absence"
  | "workday"
  | "upcoming_assignments"
  | "confirm_attendance"
  | "report_unavailability"
  | "payroll_receipt";

export type WhatsAppMessageDirection = "INBOUND" | "OUTBOUND";
export type WhatsAppMessageType = "TEXT" | "LOCATION" | "UNKNOWN" | "DOCUMENT";

export interface BotSession {
  id: string;
  companyId: string;
  employeeId: string;
  operationId: string | null;
  employeeWorkdayId: string | null;
  attendanceRecordId: string | null;
  phoneNumber: string;
  state: BotSessionState;
  intent: BotSessionIntent | null;
  contextJson: string | null;
  failedAttempts: number;
  /** Optimistic fencing token (Phase 6.1); defaults to 0 when column absent in older DBs. */
  sessionVersion: number;
  lastMessageSid: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationSelectionOption {
  operationId: string;
  /** Occurrence identity for unavailability; omitted only for legacy sessions. */
  employeeWorkdayId?: string | null;
  serviceName: string;
  serviceAddress: string | null;
  serviceLocality: string | null;
  scheduledStart: string;
}

export interface WorkdaySessionSelectionOption {
  employeeWorkdayId: string;
  operationWorkdayId: string;
  operationId: string;
  operationShiftId?: string | null;
  shiftCodeSnapshot?: string | null;
  shiftNameSnapshot?: string | null;
  attendanceRecordId?: string | null;
  /** Mixed llegada/salida selection (location-first). */
  attendanceAction?: "CHECK_IN" | "CHECK_OUT";
  checkoutWithoutArrival?: boolean;
  serviceName: string;
  serviceAddress: string | null;
  serviceLocality: string | null;
  expectedStartAt: string;
  expectedEndAt: string | null;
  workDate: string;
  checkInAt?: string | null;
}

/** Location captured before workday disambiguation (location-first attendance). */
export interface PendingBotLocation {
  latitude: number;
  longitude: number;
  messageSid: string;
  receivedAt: string;
}

export interface BotSessionContext {
  /** Stable snapshot used to resolve numeric menu responses contextually. */
  menuOptions?: BotSessionMenuOptionKey[];
  workdayOptions?: WorkdaySessionSelectionOption[];
  operationOptions?: OperationSelectionOption[];
  /** @deprecated Read compat — see legacy-operation-session-context.ts */
  inventoryOptions?: OperationSelectionOption[];
  /**
   * When the employee shared LOCATION before selecting among multiple jornadas,
   * reuse these coordinates after selection instead of asking again.
   */
  pendingLocation?: PendingBotLocation;
  /** WAITING_CHECKOUT_LOCATION without prior check-in attendance. */
  checkoutWithoutArrival?: boolean;
  flow?: "ABSENCE_REQUEST" | "ABSENCE_EDIT" | "ABSENCE_OVERLAP_PROMPT";
  /** Editable request picker (WhatsApp self-service edit). */
  absenceEditOptions?: string[];
  /** Snapshot for WAITING_ABSENCE_KIND_SELECTION (unified absence/unavailability entry). */
  absenceKindOptions?: Array<"single_workday" | "absence" | "vacation" | "edit_request">;
  attendanceConfirmation?: {
    operationId: string;
    /** @deprecated Read compat for sessions created before Phase 3 rename */
    inventoryId?: string;
    notificationId?: string;
    scheduleVersion: number;
    /** ISO scheduledStart — business validity end (exclusive). */
    validUntil?: string;
    /** RECURRING occurrence. Absent on ONE_TIME assignment sessions. */
    employeeWorkdayId?: string | null;
  };
  absenceDraft?: {
    requestId?: string;
    editAll?: boolean;
    absenceTypeId?: string;
    absenceTypeCode?: string;
    /** Unified flow: type list excludes VACATION after "Informar una ausencia". */
    excludeVacationType?: boolean;
    startDate?: string;
    endDate?: string;
    reason?: string;
    calculationFingerprint?: {
      absenceTypeId: string;
      startDate: string;
      endDate: string;
      startPeriod: string;
      endPeriod: string;
      calendarId: string;
      calendarVersion: number;
      countingMode: string;
      timezone: string;
      totalDays: number;
      calculationVersion: number;
      inputHash: string;
    };
  };
  payrollReceiptQuery?: {
    year: number;
    month: number;
  };
}

export type WhatsAppMessageProcessingStatus = "RECEIVED" | "PROCESSED" | "FAILED" | "DUPLICATE";

export interface WhatsAppMessage {
  id: string;
  companyId: string;
  messageSid: string | null;
  direction: WhatsAppMessageDirection;
  employeeId: string | null;
  phoneFrom: string;
  phoneTo: string;
  messageType: WhatsAppMessageType;
  body: string | null;
  latitude: number | null;
  longitude: number | null;
  status: string | null;
  rawPayload: string | null;
  processingStatus: WhatsAppMessageProcessingStatus | null;
  processingErrorCode: string | null;
  processedAt: string | null;
  createdAt: string;
  conversationId?: string | null;
  correlationId?: string | null;
  causationId?: string | null;
  provider?: string | null;
  providerMessageSid?: string | null;
  templateSid?: string | null;
  templateName?: string | null;
  templateVariablesJson?: string | null;
  providerStatus?: string | null;
  providerErrorCode?: string | null;
  providerErrorMessage?: string | null;
  sentAt?: string | null;
  deliveredAt?: string | null;
  readAt?: string | null;
  failedAt?: string | null;
  updatedAt?: string | null;
  notificationId?: string | null;
}

export interface TwilioWebhookPayload {
  MessageSid: string;
  From: string;
  To: string;
  Body?: string;
  Latitude?: string;
  Longitude?: string;
  Address?: string;
  Label?: string;
  NumMedia?: string;
  ButtonPayload?: string;
  OriginalRepliedMessageSid?: string;
}

export interface CompatibleOperation {
  id: string;
  serviceId: string;
  serviceName: string;
  serviceAddress: string | null;
  serviceLocality: string | null;
  serviceLatitude: number;
  serviceLongitude: number;
  allowedRadiusMeters: number;
  scheduledStart: string;
  scheduledEnd: string | null;
  earlyToleranceMinutes: number;
  lateToleranceMinutes: number;
  status: string;
}

export interface CheckoutEligibleOperation extends CompatibleOperation {
  attendanceId: string;
}
