import assert from "node:assert/strict";
import { it } from "node:test";
import { whatsappMessageCostLedgerRepository } from "../../repositories/whatsapp/whatsapp-message-cost-ledger.repository";
import { mapLedgerRow } from "../../repositories/whatsapp/whatsapp-message-cost-ledger.types";
import { whatsappMessageCostQueryService } from "./whatsapp-message-cost-query.service";

it("keeps the WhatsApp cost export byte-for-byte compatible", async (t) => {
  const row = mapLedgerRow({
    id: "ledger-1",
    company_id: "company-1",
    company_name_snapshot: 'Dinamic, "AR"',
    provider_message_sid: "SMabc",
    sent_at: new Date("2026-09-01T12:00:00Z"),
    recipient_phone_masked: "+54911******11",
    message_kind: "TEMPLATE",
    template_sid: "HXabc",
    template_name: "Bienvenida",
    flow_label: "Alta",
    provider_status: "delivered",
    pricing_category: "utility",
    price_amount: "0.005",
    currency: "USD",
    cost_quality: "CONFIRMED",
    cost_source: "TWILIO_MESSAGE_RESOURCE",
    last_synced_at: new Date("2026-09-01T13:00:00Z"),
    sync_attempt_count: 2,
    last_sync_error_code: "EXAMPLE",
  });
  const exportRows = t.mock.method(whatsappMessageCostLedgerRepository, "listForExport", async () => [row]);
  const csv = await whatsappMessageCostQueryService.exportCsv({ year: 2026, month: 9 });
  assert.equal(exportRows.mock.callCount(), 1);
  assert.equal(csv, [
    "\uFEFFid,companyId,companyNameSnapshot,providerMessageSid,sentAt,recipientPhoneMasked,messageKind,templateSid,templateName,flowLabel,providerStatus,pricingCategory,priceAmount,currency,costQuality,costSource,lastSyncedAt,syncAttemptCount,lastSyncErrorCode",
    'ledger-1,company-1,"Dinamic, ""AR""",SMabc,2026-09-01T12:00:00.000Z,"\'+54911******11",TEMPLATE,HXabc,Bienvenida,Alta,delivered,utility,0.005,USD,CONFIRMED,TWILIO_MESSAGE_RESOURCE,2026-09-01T13:00:00.000Z,2,EXAMPLE',
  ].join("\n"));
});
