/**
 * Create (or rotate) an integration API client for a company.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/create-integration-client.ts \
 *     --company TRY01 --name claudecode --webhook https://example.com/hook \
 *     --external-code LAC
 *
 * Prints the keyId + secret ONCE. Only the encrypted secret is stored.
 */
import { prisma } from "../src/server/db";
import { generateApiCredentials } from "../src/server/integration/crypto";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const companyCode = arg("company");
  const name = arg("name") || "claudecode";
  const webhook = arg("webhook") || null;
  const externalCode = arg("external-code");
  if (!companyCode) {
    console.error("Usage: --company <CODE> [--name <name>] [--webhook <url>] [--external-code <code>]");
    process.exit(1);
  }
  const company = await prisma.company.findUnique({ where: { code: companyCode } });
  if (!company) {
    console.error(`Company not found: ${companyCode}`);
    process.exit(1);
  }
  if (externalCode) {
    await prisma.company.update({
      where: { id: company.id },
      data: { externalCompanyCode: externalCode },
    });
  }
  const creds = generateApiCredentials();
  const client = await prisma.apiClient.create({
    data: {
      companyId: company.id,
      name,
      keyId: creds.keyId,
      secretEnc: creds.secretEnc,
      webhookUrl: webhook,
    },
    select: { id: true, keyId: true, name: true, webhookUrl: true, createdAt: true },
  });
  console.log(
    JSON.stringify(
      {
        company: { id: company.id, code: company.code, name: company.name },
        client: { ...client, createdAt: client.createdAt.toISOString() },
        secret: creds.secret,
        authorization: `Bearer ${creds.keyId}.${creds.secret}`,
      },
      null,
      2,
    ),
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
