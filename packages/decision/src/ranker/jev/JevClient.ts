import { JevError } from "./JevError.js";
import {
  JevErrorBodySchema,
  type JevRequest,
  type JevResponse,
  JevResponseSchema,
} from "./schemas.js";

export type JevClientOptions = {
  /** TypeSafe API key; the agent package reads it from env TYPESAFE_API_KEY. */
  apiKey: string;
  baseUrl?: string;
  /** Per-request timeout (default 3000 ms). */
  timeoutMs?: number;
  /** Injectable for tests. */
  fetch?: typeof fetch;
};

/** Minimal typed client for POST /v1/systemone. Plain fetch + Zod (no vendor SDK needed). */
export class JevClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: JevClientOptions) {
    this.baseUrl = options.baseUrl ?? "https://api.typesafe.ai";
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.fetchImpl = options.fetch ?? fetch;
  }

  async systemOne(request: JevRequest, signal?: AbortSignal): Promise<JevResponse> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/v1/systemone`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify(request),
        signal: combined,
      });
      if (!res.ok) throw await this.httpError(res);
      return this.parse(await res.json());
    } catch (error) {
      throw this.classify(error, signal, timeout);
    }
  }

  private parse(body: unknown): JevResponse {
    const parsed = JevResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new JevError("response", `Malformed Jev response: ${parsed.error.message}`);
    }
    return parsed.data;
  }

  private async httpError(res: Response): Promise<JevError> {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 300);
    try {
      const body = JevErrorBodySchema.safeParse(JSON.parse(text));
      if (body.success) detail = JSON.stringify(body.data.detail).slice(0, 300);
    } catch {
      // non-JSON body: keep raw text
    }
    return new JevError("http", `Jev HTTP ${res.status}: ${detail}`, res.status);
  }

  private classify(
    error: unknown,
    signal: AbortSignal | undefined,
    timeout: AbortSignal,
  ): JevError {
    if (error instanceof JevError) return error;
    if (signal?.aborted)
      return new JevError("aborted", "Jev request aborted", undefined, { cause: error });
    if (timeout.aborted) {
      return new JevError(
        "timeout",
        `Jev request timed out after ${this.timeoutMs} ms`,
        undefined,
        {
          cause: error,
        },
      );
    }
    if (error instanceof SyntaxError) {
      return new JevError("response", "Jev response was not JSON", undefined, { cause: error });
    }
    return new JevError("network", `Jev request failed: ${String(error)}`, undefined, {
      cause: error,
    });
  }
}
