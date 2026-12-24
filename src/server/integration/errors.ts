export type IntegrationErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION"
  | "NOT_FOUND"
  | "DUPLICATE"
  | "PERIOD_CLOSED"
  | "ACCOUNT_NOT_MAPPED"
  | "UNBALANCED"
  | "INVALID_ACCOUNT"
  | "CHAIN_CONFLICT"
  | "FORBIDDEN"
  | "INTERNAL";

export class IntegrationError extends Error {
  code: IntegrationErrorCode;
  status: number;
  constructor(code: IntegrationErrorCode, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status ?? STATUS[code] ?? 400;
  }
}

const STATUS: Record<IntegrationErrorCode, number> = {
  UNAUTHORIZED: 401,
  VALIDATION: 400,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  PERIOD_CLOSED: 409,
  ACCOUNT_NOT_MAPPED: 422,
  UNBALANCED: 400,
  INVALID_ACCOUNT: 422,
  CHAIN_CONFLICT: 409,
  FORBIDDEN: 403,
  INTERNAL: 500,
};

export function toErrorResponse(error: unknown): {
  body: { error: { code: string; message: string } };
  status: number;
} {
  if (error instanceof IntegrationError) {
    return {
      body: { error: { code: error.code, message: error.message } },
      status: error.status,
    };
  }
  const message = error instanceof Error ? error.message : "Internal error";
  return {
    body: { error: { code: "INTERNAL", message } },
    status: 500,
  };
}
