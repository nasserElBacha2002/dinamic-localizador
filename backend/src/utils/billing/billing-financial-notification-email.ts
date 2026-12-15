import { env } from "../../config/env";
import type { BillingFinancialNotificationKind } from "../../constants/billing-financial-notification";
import { billingFinancialBankTransferConfig } from "../../config/billing-financial-bank-transfer";
import { escapeHtml } from "../../services/billing/commercial-trial-reminder.service";

export type FinancialNotificationEmailContext = {
  companyName: string;
  planName?: string | null;
  contractPeriodStart?: Date | null;
  contractPeriodEnd?: Date | null;
  originalAmount?: string | null;
  currency?: string | null;
  paidAmount?: string | null;
  /** Movement amount at event time (payment/reversal notification). */
  eventMovementAmount?: string | null;
  eventNetPaidAmount?: string | null;
  pendingBalance?: string | null;
  dueAt?: Date | null;
  /** Episode-level causal totals; never a single-obligation stand-in for company debt. */
  episodeCausalByCurrency?: Array<{
    currency: string;
    pendingBalance: string;
    obligationCount: number;
  }>;
};

const plain = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();

const portalUrl = (): string => `${env.FRONTEND_URL.replace(/\/$/, "")}/settings/company/financial`;

const formatMoney = (amount: string | null | undefined, currency: string | null | undefined): string => {
  if (!amount || !currency) {
    return "—";
  }
  return `${amount} ${currency}`;
};

import { BILLING_FINANCIAL_NOTIFICATION_TIMEZONE } from "./billing-financial-notification-temporal-policy";

const TZ_AR = BILLING_FINANCIAL_NOTIFICATION_TIMEZONE;

const formatPeriod = (start?: Date | null, end?: Date | null): string => {
  if (!start || !end) {
    return "—";
  }
  const startLabel = start.toLocaleDateString("es-AR", { timeZone: TZ_AR, dateStyle: "long" });
  const endLabel = end.toLocaleDateString("es-AR", { timeZone: TZ_AR, dateStyle: "long" });
  return `${startLabel} – ${endLabel}`;
};

const bankInstructionsBlock = (currency?: string | null): { text: string; html: string } => {
  if (!currency) {
    return { text: "", html: "" };
  }
  let account;
  try {
    account = billingFinancialBankTransferConfig.getBankInstructionsForCurrency(currency);
  } catch {
    return { text: "", html: "" };
  }
  const lines = [
    `Titular: ${account.holderName}`,
    `Banco: ${account.bankName}`,
    `Tipo: ${account.accountType}`,
    `Cuenta: ${account.accountNumber}`,
  ];
  const text = `Instrucciones bancarias (${currency}):\n${lines.join("\n")}`;
  const html = `<p><strong>Instrucciones bancarias (${escapeHtml(currency)})</strong></p><ul>${lines
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join("")}</ul>`;
  return { text, html };
};

const commonFooter = (): { text: string; html: string } => ({
  text: `\nPortal financiero: ${portalUrl()}\n\n— Dinamic Operations`,
  html: `<p><a href="${escapeHtml(portalUrl())}">Ir al portal financiero</a></p><p>— Dinamic Operations</p>`,
});

const snapshotMoneyLines = (
  context: FinancialNotificationEmailContext,
  kind?: BillingFinancialNotificationKind,
): Array<{ text: string; html: string }> => {
  const currency = context.currency;
  if (kind === "PAYMENT_PARTIAL" || kind === "PAYMENT_COMPLETE") {
    return [
      context.eventMovementAmount
        ? {
            text: `Importe del movimiento: ${formatMoney(context.eventMovementAmount, currency)}`,
            html: `<li>Importe del movimiento: ${escapeHtml(formatMoney(context.eventMovementAmount, currency))}</li>`,
          }
        : null,
      context.eventNetPaidAmount
        ? {
            text: `Total abonado neto (al momento del evento): ${formatMoney(context.eventNetPaidAmount, currency)}`,
            html: `<li>Total abonado neto (al momento del evento): ${escapeHtml(formatMoney(context.eventNetPaidAmount, currency))}</li>`,
          }
        : null,
      context.pendingBalance
        ? {
            text: `Saldo pendiente (al momento del evento): ${formatMoney(context.pendingBalance, currency)}`,
            html: `<li>Saldo pendiente (al momento del evento): ${escapeHtml(formatMoney(context.pendingBalance, currency))}</li>`,
          }
        : null,
    ].filter((line): line is { text: string; html: string } => line != null);
  }
  if (kind === "PAYMENT_REVERSAL") {
    return [
      context.eventMovementAmount
        ? {
            text: `Importe revertido: ${formatMoney(context.eventMovementAmount, currency)}`,
            html: `<li>Importe revertido: ${escapeHtml(formatMoney(context.eventMovementAmount, currency))}</li>`,
          }
        : null,
      context.eventNetPaidAmount
        ? {
            text: `Total abonado neto (después de la reversión): ${formatMoney(context.eventNetPaidAmount, currency)}`,
            html: `<li>Total abonado neto (después de la reversión): ${escapeHtml(formatMoney(context.eventNetPaidAmount, currency))}</li>`,
          }
        : null,
      context.pendingBalance
        ? {
            text: `Saldo pendiente (al momento del evento): ${formatMoney(context.pendingBalance, currency)}`,
            html: `<li>Saldo pendiente (al momento del evento): ${escapeHtml(formatMoney(context.pendingBalance, currency))}</li>`,
          }
        : null,
    ].filter((line): line is { text: string; html: string } => line != null);
  }
  if (kind === "SUSPENSION_APPLIED") {
    const causal = context.episodeCausalByCurrency ?? [];
    if (causal.length === 0) {
      return [];
    }
    return causal.map((row) => {
      const obligationWord = row.obligationCount === 1 ? "obligación" : "obligaciones";
      const line = `Deuda causal del episodio (${row.currency}): ${formatMoney(row.pendingBalance, row.currency)} (${row.obligationCount} ${obligationWord})`;
      return {
        text: line,
        html: `<li>${escapeHtml(line)}</li>`,
      };
    });
  }
  if (kind === "SUSPENSION_RESOLVED") {
    return [];
  }
  const legacyPaid = context.paidAmount
      ? [
          {
            text: `Abonado: ${formatMoney(context.paidAmount, currency)}`,
            html: `<li>Abonado: ${escapeHtml(formatMoney(context.paidAmount, currency))}</li>`,
          },
        ]
      : [];
  const pending = context.pendingBalance
    ? [
        {
          text: `Saldo pendiente: ${formatMoney(context.pendingBalance, currency)}`,
          html: `<li>Saldo pendiente: ${escapeHtml(formatMoney(context.pendingBalance, currency))}</li>`,
        },
      ]
    : [];
  return [...legacyPaid, ...pending];
};

const buildBody = (input: {
  introText: string;
  introHtml: string;
  context: FinancialNotificationEmailContext;
  includeBank?: boolean;
  notificationKind?: BillingFinancialNotificationKind;
}): { subject: string; text: string; html: string } => {
  const company = plain(input.context.companyName);
  const subject = input.introText.split("\n")[0] ?? `Notificación financiera — ${company}`;
  const moneyLines = snapshotMoneyLines(input.context, input.notificationKind);
  const episodeKind =
    input.notificationKind === "SUSPENSION_APPLIED" ||
    input.notificationKind === "SUSPENSION_RESOLVED";
  const detailsText = [
    `Empresa: ${company}`,
    input.context.planName ? `Plan: ${input.context.planName}` : null,
    episodeKind
      ? null
      : `Período: ${formatPeriod(input.context.contractPeriodStart, input.context.contractPeriodEnd)}`,
    episodeKind
      ? null
      : `Importe: ${formatMoney(input.context.originalAmount, input.context.currency)}`,
    ...moneyLines.map((line) => line.text),
    input.context.dueAt
      ? `Vencimiento: ${input.context.dueAt.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "long" })}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
  const bank = input.includeBank ? bankInstructionsBlock(input.context.currency) : { text: "", html: "" };
  const footer = commonFooter();
  const text = `${input.introText}\n\n${detailsText}${bank.text ? `\n\n${bank.text}` : ""}${footer.text}`;
  const html = `${input.introHtml}<ul>${[
    `<li>Empresa: <strong>${escapeHtml(company)}</strong></li>`,
    input.context.planName
      ? `<li>Plan: ${escapeHtml(plain(input.context.planName))}</li>`
      : null,
    episodeKind
      ? null
      : `<li>Período: ${escapeHtml(formatPeriod(input.context.contractPeriodStart, input.context.contractPeriodEnd))}</li>`,
    episodeKind
      ? null
      : `<li>Importe: ${escapeHtml(formatMoney(input.context.originalAmount, input.context.currency))}</li>`,
    ...moneyLines.map((line) => line.html),
    input.context.dueAt
      ? `<li>Vencimiento: ${escapeHtml(input.context.dueAt.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "long" }))}</li>`
      : null,
  ]
    .filter(Boolean)
    .join("")}</ul>${bank.html}${footer.html}`;
  return { subject, text, html };
};

export const buildPaidContractConfirmationEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Confirmación de contratación — ${plain(context.companyName)}`,
    introHtml: `<p>Confirmamos la contratación del plan para <strong>${escapeHtml(plain(context.companyName))}</strong>.</p><p>Tu servicio ya está habilitado. Para mantener la cuenta al día, podés abonar la primera obligación por transferencia usando las instrucciones bancarias.</p>`,
    context,
    includeBank: true,
  });

export const buildNewObligationEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Nueva obligación financiera — ${plain(context.companyName)}`,
    introHtml: `<p>Se generó una nueva obligación financiera para <strong>${escapeHtml(plain(context.companyName))}</strong>.</p>`,
    context,
    includeBank: true,
  });

export const buildDueReminderBeforeEmail = (
  context: FinancialNotificationEmailContext,
  daysUntilDue: number | null,
): { subject: string; text: string; html: string } => {
  const dueLabel =
    context.dueAt?.toLocaleDateString("es-AR", { timeZone: TZ_AR, dateStyle: "long" }) ?? "—";
  const company = plain(context.companyName);
  if (daysUntilDue == null || daysUntilDue <= 0) {
    return buildBody({
      introText: `Recordatorio de vencimiento el ${dueLabel} — ${company}`,
      introHtml: `<p>Te recordamos que una obligación financiera vence el <strong>${escapeHtml(dueLabel)}</strong>.</p>`,
      context,
      includeBank: true,
      notificationKind: "DUE_REMINDER_BEFORE",
    });
  }
  const dayWord = daysUntilDue === 1 ? "día" : "días";
  return buildBody({
    introText: `Recordatorio: vencimiento en ${daysUntilDue} ${dayWord} (${dueLabel}) — ${company}`,
    introHtml: `<p>Te recordamos que una obligación financiera vence en <strong>${daysUntilDue}</strong> ${dayWord} (<strong>${escapeHtml(dueLabel)}</strong>).</p>`,
    context,
    includeBank: true,
    notificationKind: "DUE_REMINDER_BEFORE",
  });
};

export const buildDueReminderOnEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Vencimiento hoy — ${plain(context.companyName)}`,
    introHtml: `<p>Hoy vence una obligación financiera pendiente.</p>`,
    context,
    includeBank: true,
    notificationKind: "DUE_REMINDER_ON",
  });

export const buildPaymentPartialEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Pago parcial registrado — ${plain(context.companyName)}`,
    introHtml: `<p>Registramos un pago parcial por transferencia bancaria.</p>`,
    context,
    includeBank: false,
    notificationKind: "PAYMENT_PARTIAL",
  });

export const buildPaymentCompleteEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Pago completo registrado — ${plain(context.companyName)}`,
    introHtml: `<p>La obligación quedó saldada. ¡Gracias!</p>`,
    context,
    includeBank: false,
    notificationKind: "PAYMENT_COMPLETE",
  });

export const buildPaymentReversalEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Reversión de pago — ${plain(context.companyName)}`,
    introHtml: `<p>Se revirtió un pago previamente registrado. Revisá el saldo en el portal financiero.</p>`,
    context: { ...context, paidAmount: null },
    includeBank: true,
    notificationKind: "PAYMENT_REVERSAL",
  });

export const buildSuspensionProximityEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Aviso: suspensión por mora próxima — ${plain(context.companyName)}`,
    introHtml: `<p>Tu cuenta está cerca de una suspensión operativa por mora en el pago. Regularizá el saldo pendiente para evitar la interrupción del servicio.</p>`,
    context,
    includeBank: true,
    notificationKind: "SUSPENSION_PROXIMITY",
  });

export const buildSuspensionAppliedEmail = (
  context: FinancialNotificationEmailContext,
): { subject: string; text: string; html: string } =>
  buildBody({
    introText: `Servicio suspendido por mora — ${plain(context.companyName)}`,
    introHtml: `<p>Suspendimos temporalmente las acciones operativas por mora en el pago. Podés consultar información histórica y cerrar asistencias ya iniciadas antes de la suspensión.</p>`,
    context,
    includeBank: true,
    notificationKind: "SUSPENSION_APPLIED",
  });

export const buildSuspensionResolvedEmail = (
  context: FinancialNotificationEmailContext,
  options?: { otherOperationalRestrictionsRemain?: boolean },
): { subject: string; text: string; html: string } => {
  const restoredHtml = options?.otherOperationalRestrictionsRemain
    ? `<p>Levantamos la suspensión operativa por mora. Pueden seguir vigentes otras restricciones comerciales o administrativas; revisá el estado de tu cuenta.</p>`
    : `<p>Levantamos la suspensión operativa por mora. El acceso operativo queda sujeto al resto de las condiciones comerciales de la cuenta.</p>`;
  const restoredText = options?.otherOperationalRestrictionsRemain
    ? "Levantamos la suspensión operativa por mora. Pueden seguir vigentes otras restricciones comerciales o administrativas."
    : "Levantamos la suspensión operativa por mora. El acceso operativo queda sujeto al resto de las condiciones comerciales de la cuenta.";
  return buildBody({
    introText: `Suspensión por mora resuelta — ${plain(context.companyName)} ${restoredText}`,
    introHtml: restoredHtml,
    context,
    includeBank: false,
    notificationKind: "SUSPENSION_RESOLVED",
  });
};