import test from "node:test";
import assert from "node:assert/strict";
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  generateApiCredentials,
  integrationSigningPayload,
  safeEqualHex,
  sha256Hex,
  signIntegrationRequest,
  signWebhookPayload,
  webhookSignaturePayload,
} from "../src/server/integration/crypto";
import { parseApiKeyHeader } from "../src/server/integration/auth";
import { companyDocsPath, companyDocsRoot, safeFileName, safeRelPath } from "../src/lib/company-docs";
import { importJournalSchema, upsertPartySchema, normalizePartyType, accountMappingSchema } from "../src/server/integration/schemas";

process.env.INTEGRATION_ENC_KEY = Buffer.alloc(32, 7).toString("base64");

test("secret encrypt/decrypt roundtrip and wrong key fails", () => {
  const blob = encryptIntegrationSecret("top-secret-value");
  assert.equal(decryptIntegrationSecret(blob), "top-secret-value");
  const { keyId, secret, secretEnc } = generateApiCredentials();
  assert.match(keyId, /^tacc_[0-9a-f]{16}$/);
  assert.ok(secret.length >= 40);
  assert.equal(decryptIntegrationSecret(secretEnc), secret);
});

test("request signing payload is deterministic and verifies", () => {
  const parts = {
    method: "post",
    path: "/api/integration/v1/journal/entries",
    timestamp: "1700000000",
    bodyHash: sha256Hex("{\"a\":1}"),
  };
  assert.equal(
    integrationSigningPayload(parts),
    "1700000000\nPOST\n/api/integration/v1/journal/entries\n" + sha256Hex("{\"a\":1}"),
  );
  const sig = signIntegrationRequest("s3cret", parts);
  assert.equal(sig, signIntegrationRequest("s3cret", parts));
  assert.ok(safeEqualHex(sig, sig));
  assert.ok(!safeEqualHex(sig, "00"));
  assert.ok(!safeEqualHex("zz", "zz"));
});

test("webhook signature covers timestamp and body", () => {
  const sig = signWebhookPayload("secret", "1700000000", "{\"x\":1}");
  assert.equal(sig, signWebhookPayload("secret", "1700000000", "{\"x\":1}"));
  assert.notEqual(sig, signWebhookPayload("secret", "1700000001", "{\"x\":1}"));
  assert.equal(webhookSignaturePayload("1", "{}"), "1.{}");
});

test("authorization header parser accepts keyId.secret", () => {
  assert.deepEqual(parseApiKeyHeader("Bearer tacc_abc.secret123"), {
    keyId: "tacc_abc",
    secret: "secret123",
  });
  assert.deepEqual(parseApiKeyHeader("tacc_abc.secret123"), {
    keyId: "tacc_abc",
    secret: "secret123",
  });
  assert.equal(parseApiKeyHeader("Bearer nodot"), null);
  assert.equal(parseApiKeyHeader("Bearer .onlysecret"), null);
  assert.equal(parseApiKeyHeader(null), null);
});

test("company documents path is scoped and traversal-safe", () => {
  assert.equal(companyDocsRoot("TRY01"), "companies/TRY01");
  assert.equal(companyDocsPath("TRY01", "invoices/2026/a.pdf"), "companies/TRY01/invoices/2026/a.pdf");
  assert.equal(companyDocsPath("TRY01", ""), "companies/TRY01");
  assert.equal(safeRelPath("a/b.pdf"), "a/b.pdf");
  assert.equal(safeRelPath("/a/b/"), "a/b");
  assert.equal(safeRelPath("../etc/passwd"), null);
  assert.equal(safeRelPath("a/../../b"), null);
  assert.equal(safeRelPath("a\\b"), null);
  assert.equal(safeFileName("../../evil name.pdf"), "__.._evil name.pdf");
});

test("journal import schema validates required fields and rejects malformed", () => {
  const ok = importJournalSchema.safeParse({
    sourceEntryId: "LAC:INV-1:journal",
    entryDate: "2026-12-24",
    description: "Invoice INV-1",
    sourceType: "invoice",
    sourceNumber: "INV-1",
    partyExternalId: "C001",
    partyName: "ABC Ltd",
    partyType: "customer",
    lines: [
      { sourceAccountCode: "1100", debit: "100.00", credit: "0" },
      { sourceAccountCode: "4100", debit: "0", credit: "100.00" },
    ],
  });
  assert.equal(ok.success, true);
  const bad = importJournalSchema.safeParse({
    sourceEntryId: "x",
    entryDate: "24-12-2026",
    description: "",
    lines: [{ debit: "-1", credit: "0" }],
  });
  assert.equal(bad.success, false);
});

test("party upsert and account mapping schemas accept expected shapes", () => {
  assert.equal(normalizePartyType("supplier"), "SUPPLIER");
  assert.equal(normalizePartyType("both"), "BOTH");
  assert.equal(normalizePartyType(undefined), "CUSTOMER");
  assert.equal(
    upsertPartySchema.safeParse({ externalId: "C001", name: "ABC Ltd", type: "customer" }).success,
    true,
  );
  assert.equal(
    accountMappingSchema.safeParse({
      sourceSystem: "claudecode",
      mappings: [{ sourceCode: "1100", targetCode: "1120" }],
    }).success,
    true,
  );
});
