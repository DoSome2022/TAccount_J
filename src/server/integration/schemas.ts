import { z } from "zod";

const AMOUNT = /^\d{1,15}(\.\d{1,2})?$/;

export const integrationLineSchema = z.object({
  accountCode: z.string().min(2).max(20).optional(),
  sourceAccountCode: z.string().min(1).max(40).optional(),
  debit: z.string().regex(AMOUNT, "金額格式錯誤").default("0"),
  credit: z.string().regex(AMOUNT, "金額格式錯誤").default("0"),
  description: z.string().max(200).optional(),
});

export const importJournalSchema = z.object({
  sourceEntryId: z.string().min(1).max(200),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式應為 YYYY-MM-DD"),
  description: z.string().min(1).max(200),
  sourceType: z.string().max(40).optional(),
  sourceNumber: z.string().max(80).optional(),
  partyExternalId: z.string().max(80).optional(),
  partyName: z.string().max(200).optional(),
  partyType: z.enum(["customer", "supplier", "both", "CUSTOMER", "SUPPLIER", "BOTH"]).optional(),
  submitForApproval: z.boolean().optional(),
  lines: z.array(integrationLineSchema).min(2).max(100),
});

export type ImportJournalInput = z.infer<typeof importJournalSchema>;

export const upsertPartySchema = z.object({
  externalId: z.string().min(1).max(80),
  name: z.string().min(1).max(200),
  type: z.enum(["customer", "supplier", "both", "CUSTOMER", "SUPPLIER", "BOTH"]).default("customer"),
  partyNo: z.string().max(40).optional(),
});

export const accountMappingSchema = z.object({
  sourceSystem: z.string().min(1).max(40),
  mappings: z
    .array(
      z.object({
        sourceCode: z.string().min(1).max(40),
        targetCode: z.string().min(1).max(20),
      }),
    )
    .min(1)
    .max(500),
});

export const voidJournalSchema = z.object({
  sourceEntryId: z.string().min(1).max(200),
  reason: z.string().max(200).optional(),
});

export const documentUploadMetaSchema = z.object({
  documentType: z.string().min(1).max(40),
  documentNo: z.string().max(80).optional(),
  sourceId: z.string().max(200).optional(),
  partyExternalId: z.string().max(80).optional(),
  entrySourceId: z.string().max(200).optional(),
  fileName: z.string().min(1).max(255).optional(),
});

export function normalizePartyType(
  t: string | undefined,
): "CUSTOMER" | "SUPPLIER" | "BOTH" {
  const v = (t ?? "customer").toLowerCase();
  if (v === "supplier") return "SUPPLIER";
  if (v === "both") return "BOTH";
  return "CUSTOMER";
}

const BANK_AMOUNT = /^-?\d{1,15}(\.\d{1,2})?$/;

export const bankTransactionSchema = z.object({
  externalId: z.string().min(1).max(200),
  txnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式應為 YYYY-MM-DD"),
  description: z.string().min(1).max(300),
  amount: z.string().regex(BANK_AMOUNT, "金額格式錯誤（正數入帳、負數出帳）"),
  reference: z.string().max(120).optional(),
});

export const bankTransactionsImportSchema = z.object({
  transactions: z.array(bankTransactionSchema).min(1).max(1000),
});

export const bankMatchSchema = z.object({
  transactionId: z.string().optional(),
  externalId: z.string().optional(),
  entryId: z.string().optional(),
  entryNo: z.number().int().positive().optional(),
}).refine((v) => v.transactionId || v.externalId, {
  message: "需要 transactionId 或 externalId",
}).refine((v) => v.entryId || v.entryNo, {
  message: "需要 entryId 或 entryNo",
});
