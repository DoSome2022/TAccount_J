-- CreateEnum
CREATE TYPE "PendingEntryStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BankTransactionStatus" AS ENUM ('UNMATCHED', 'MATCHED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "document_records" ADD COLUMN     "entryId" TEXT;

-- CreateTable
CREATE TABLE "period_locks" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "note" TEXT,
    "lockedById" TEXT,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "period_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_journal_entries" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sourceSystem" TEXT NOT NULL,
    "sourceEntryId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "PendingEntryStatus" NOT NULL DEFAULT 'PENDING',
    "submittedByExternal" TEXT,
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "postedEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "pending_journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_transactions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sourceSystem" TEXT NOT NULL DEFAULT 'claudecode',
    "externalId" TEXT NOT NULL,
    "txnDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" TEXT,
    "status" "BankTransactionStatus" NOT NULL DEFAULT 'UNMATCHED',
    "matchedEntryId" TEXT,
    "matchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "period_locks_companyId_idx" ON "period_locks"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "period_locks_companyId_period_key" ON "period_locks"("companyId", "period");

-- CreateIndex
CREATE INDEX "pending_journal_entries_companyId_status_idx" ON "pending_journal_entries"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pending_journal_entries_companyId_sourceSystem_sourceEntryI_key" ON "pending_journal_entries"("companyId", "sourceSystem", "sourceEntryId");

-- CreateIndex
CREATE INDEX "bank_transactions_companyId_txnDate_idx" ON "bank_transactions"("companyId", "txnDate");

-- CreateIndex
CREATE INDEX "bank_transactions_companyId_status_idx" ON "bank_transactions"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transactions_companyId_sourceSystem_externalId_key" ON "bank_transactions"("companyId", "sourceSystem", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "document_records_companyId_entryId_idx" ON "document_records"("companyId", "entryId");

-- AddForeignKey
ALTER TABLE "period_locks" ADD CONSTRAINT "period_locks_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_journal_entries" ADD CONSTRAINT "pending_journal_entries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_matchedEntryId_fkey" FOREIGN KEY ("matchedEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

