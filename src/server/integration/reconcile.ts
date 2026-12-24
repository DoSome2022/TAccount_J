/** Pure reconciliation arithmetic (amounts are signed HKD cents). */
export function summarizeReconciliation(input: {
  ledgerCents: number;
  statementCents: number;
  matchedCount: number;
  unmatchedCount: number;
}): {
  differenceCents: number;
  reconciled: boolean;
  totalCount: number;
} {
  const differenceCents = input.ledgerCents - input.statementCents;
  return {
    differenceCents,
    reconciled: differenceCents === 0 && input.unmatchedCount === 0,
    totalCount: input.matchedCount + input.unmatchedCount,
  };
}
