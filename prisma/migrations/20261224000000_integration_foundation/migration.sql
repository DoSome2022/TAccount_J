-- CreateEnum
CREATE TYPE "PartyType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'BOTH');

-- CreateEnum
CREATE TYPE "IntegrationEventStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "externalCompanyCode" TEXT,
ADD COLUMN     "requireApprovalForIntegration" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "externalActor" TEXT,
ADD COLUMN     "partyId" TEXT,
ADD COLUMN     "sourceEntryId" TEXT,
ADD COLUMN     "sourceNumber" TEXT,
ADD COLUMN     "sourceSystem" TEXT,
ADD COLUMN     "sourceType" TEXT;

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "externalActor" TEXT,
ADD COLUMN     "externalEntityId" TEXT,
ADD COLUMN     "sourceSystem" TEXT;

-- CreateTable
CREATE TABLE "api_clients" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "secretEnc" JSONB NOT NULL,
    "webhookUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_mappings" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sourceSystem" TEXT NOT NULL,
    "sourceCode" TEXT NOT NULL,
    "targetCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parties" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "externalId" TEXT,
    "partyNo" TEXT,
    "name" TEXT NOT NULL,
    "type" "PartyType" NOT NULL DEFAULT 'CUSTOMER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_records" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "documentNo" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "sha256" TEXT NOT NULL,
    "dropboxPath" TEXT NOT NULL,
    "sourceSystem" TEXT,
    "sourceId" TEXT,
    "partyId" TEXT,
    "externalActor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_events" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "payload" JSONB NOT NULL,
    "status" "IntegrationEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "integration_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_clients_keyId_key" ON "api_clients"("keyId");

-- CreateIndex
CREATE INDEX "api_clients_companyId_idx" ON "api_clients"("companyId");

-- CreateIndex
CREATE INDEX "account_mappings_companyId_sourceSystem_idx" ON "account_mappings"("companyId", "sourceSystem");

-- CreateIndex
CREATE UNIQUE INDEX "account_mappings_companyId_sourceSystem_sourceCode_key" ON "account_mappings"("companyId", "sourceSystem", "sourceCode");

-- CreateIndex
CREATE INDEX "parties_companyId_idx" ON "parties"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "parties_companyId_externalId_key" ON "parties"("companyId", "externalId");

-- CreateIndex
CREATE INDEX "document_records_companyId_documentType_idx" ON "document_records"("companyId", "documentType");

-- CreateIndex
CREATE INDEX "document_records_companyId_documentNo_idx" ON "document_records"("companyId", "documentNo");

-- CreateIndex
CREATE UNIQUE INDEX "document_records_companyId_sha256_key" ON "document_records"("companyId", "sha256");

-- CreateIndex
CREATE INDEX "integration_events_companyId_createdAt_idx" ON "integration_events"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "integration_events_status_createdAt_idx" ON "integration_events"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "companies_externalCompanyCode_key" ON "companies"("externalCompanyCode");

-- CreateIndex
CREATE INDEX "journal_entries_companyId_partyId_idx" ON "journal_entries"("companyId", "partyId");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_companyId_sourceSystem_sourceEntryId_key" ON "journal_entries"("companyId", "sourceSystem", "sourceEntryId");

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_clients" ADD CONSTRAINT "api_clients_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_records" ADD CONSTRAINT "document_records_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_records" ADD CONSTRAINT "document_records_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_events" ADD CONSTRAINT "integration_events_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

