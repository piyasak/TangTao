export type ErrorCode =
  | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID' | 'CONFLICT' | 'STALE_VERSION' | 'PRICE_CHANGED' | 'QUOTE_EXPIRED'
  | 'SOLD_OUT' | 'NO_STOVE' | 'SLOT_CLOSED' | 'STORE_CLOSED' | 'ILLEGAL_TRANSITION' | 'STEP_UP_REQUIRED' | 'EXPIRED' | 'DISABLED' | 'RATE_LIMITED'

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401, FORBIDDEN: 403, STEP_UP_REQUIRED: 403, NOT_FOUND: 404, INVALID: 400, DISABLED: 503, RATE_LIMITED: 429,
  CONFLICT: 409, STALE_VERSION: 409, PRICE_CHANGED: 409, QUOTE_EXPIRED: 409, SOLD_OUT: 409, NO_STOVE: 409, SLOT_CLOSED: 409,
  STORE_CLOSED: 409, ILLEGAL_TRANSITION: 409, EXPIRED: 409,
}

/** An expected failure whose Thai message is safe to show to the user. */
export class AppError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly detail?: unknown) {
    super(message)
    this.name = 'AppError'
  }
  get status() { return STATUS[this.code] }
}
