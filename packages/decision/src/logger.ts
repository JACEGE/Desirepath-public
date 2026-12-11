/** Minimal injected logger; the library never writes to the console itself. */
export interface Logger {
  warn(message: string, data?: Record<string, unknown>): void;
  info?(message: string, data?: Record<string, unknown>): void;
}

export const silentLogger: Logger = {
  warn: () => undefined,
};
