import sql from "mssql";
import { getPool } from "../../database/connection";

export type PlatformAuditInsertInput = {
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  result: "SUCCESS" | "DENIED" | "ERROR";
  previousData?: string | null;
  newData?: string | null;
};

export const platformAuditRepository = {
  async log(input: PlatformAuditInsertInput, transaction?: sql.Transaction): Promise<void> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    await request
      .input("userId", sql.UniqueIdentifier, input.userId)
      .input("action", sql.NVarChar(80), input.action)
      .input("entityType", sql.NVarChar(80), input.entityType)
      .input("entityId", sql.UniqueIdentifier, input.entityId)
      .input("result", sql.NVarChar(40), input.result)
      .input("previousData", sql.NVarChar(sql.MAX), input.previousData ?? null)
      .input("newData", sql.NVarChar(sql.MAX), input.newData ?? null)
      .query(`
        INSERT INTO platform_audit_logs (
          user_id,
          action,
          entity_type,
          entity_id,
          result,
          previous_data,
          new_data
        )
        VALUES (
          @userId,
          @action,
          @entityType,
          @entityId,
          @result,
          @previousData,
          @newData
        )
      `);
  },
};
