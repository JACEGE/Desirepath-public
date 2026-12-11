export type JevErrorKind = "http" | "timeout" | "aborted" | "network" | "response";

/** Every failure of the Jev API; the cascade treats any of them as "fall through". */
export class JevError extends Error {
  constructor(
    readonly kind: JevErrorKind,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "JevError";
  }
}
