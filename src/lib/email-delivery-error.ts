const RETRYABLE_PROVIDER_CODES = new Set(["rate_limit_exceeded", "daily_quota_exceeded", "internal_server_error", "application_error", "concurrent_idempotent_requests"]);
const UNKNOWN_PROVIDER_CODE = "unknown_error";

export class EmailDeliveryError extends Error {
  constructor(message: string, readonly code: string, readonly statusCode: number | null) {
    super(message);
    this.name = "EmailDeliveryError";
  }

  get retryable(): boolean {
    if (RETRYABLE_PROVIDER_CODES.has(this.code) || this.code === UNKNOWN_PROVIDER_CODE) return true;
    return this.statusCode === 429 || (this.statusCode ?? 0) >= 500;
  }
}

export function providerErrorCode(name: string | undefined): string {
  return name ?? UNKNOWN_PROVIDER_CODE;
}

export function isRetryableEmailError(error: unknown): boolean {
  return error instanceof EmailDeliveryError ? error.retryable : true;
}

export function emailErrorCode(error: unknown): string {
  return error instanceof EmailDeliveryError ? error.code : "unexpected_error";
}
