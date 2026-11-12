/** A user-visible trial failure: a stable `code` and an HTTP `status`. */
export class TrialError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = "TrialError";
  }
}

/** The challenge or decoded verdict did not match the protected request (HTTP 400). */
export class IntegrityValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrityValidationError";
  }
}

/** Required server-side Play Integrity configuration is missing or unusable (HTTP 503). */
export class IntegrityConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrityConfigurationError";
  }
}

/** Google could not decode or verify an integrity token (HTTP 502). */
export class IntegrityDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrityDecodeError";
  }
}
