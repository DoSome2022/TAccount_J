import test from "node:test";
import assert from "node:assert/strict";
import {
  bankMatchSchema,
  bankTransactionsImportSchema,
  importJournalSchema,
} from "../src/server/integration/schemas";
import { summarizeReconciliation } from "../src/server/integration/reconcile";

test("journal import accepts submitForApproval flag", () => {
  const r = importJournalSchema.safeParse({
    sourceEntryId: "LAC:INV-2:journal",
    entryDate: "2026-12-24",
    description: "Invoice 2",
    submitForApproval: true,
    lines: [
      { sourceAccountCode: "1100", debit: "50", credit: "0" },
      { sourceAccountCode: "4100", debit: "0", credit: "50" },
    ],
  });
  assert.equal(r.success, true);
  if (r.success) assert.equal(r.data.submitForApproval, true);
});

test("bank transaction import schema accepts signed amounts and rejects bad ones", () => {
  const ok = bankTransactionsImportSchema.safeParse({
    transactions: [
      { externalId: "HSBC-1", txnDate: "2026-12-01", description: "Receipt", amount: "1500.00" },
      { externalId: "HSBC-2", txnDate: "2026-12-02", description: "Rent", amount: "-500.50", reference: "PAY-1" },
    ],
  });
  assert.equal(ok.success, true);
  const bad = bankTransactionsImportSchema.safeParse({
    transactions: [{ externalId: "x", txnDate: "2026-12-01", description: "x", amount: "abc" }],
  });
  assert.equal(bad.success, false);
  const empty = bankTransactionsImportSchema.safeParse({ transactions: [] });
  assert.equal(empty.success, false);
});

test("bank match schema requires transaction and entry identifiers", () => {
  assert.equal(
    bankMatchSchema.safeParse({ transactionId: "t1", entryId: "e1" }).success,
    true,
  );
  assert.equal(
    bankMatchSchema.safeParse({ externalId: "HSBC-1", entryNo: 3 }).success,
    true,
  );
  assert.equal(bankMatchSchema.safeParse({ transactionId: "t1" }).success, false);
  assert.equal(bankMatchSchema.safeParse({ entryId: "e1" }).success, false);
});

test("reconciliation arithmetic reports difference and reconciled flag", () => {
  const ok = summarizeReconciliation({
    ledgerCents: 150000,
    statementCents: 150000,
    matchedCount: 2,
    unmatchedCount: 0,
  });
  assert.deepEqual(ok, { differenceCents: 0, reconciled: true, totalCount: 2 });
  const diff = summarizeReconciliation({
    ledgerCents: 150000,
    statementCents: 149000,
    matchedCount: 1,
    unmatchedCount: 1,
  });
  assert.deepEqual(diff, { differenceCents: 1000, reconciled: false, totalCount: 2 });
});
