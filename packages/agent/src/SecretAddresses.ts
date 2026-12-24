import type { CDPSession, ElementHandle, Page } from "playwright";
import type { Logger } from "@desirepath/decision";
import { SECRET_NAME } from "./secretForms.js";

const DISTINCT_LENGTH = 6;
const SAME_REQUEST_ELSEWHERE = 307;
const DOCUMENTS = { patterns: [{ urlPattern: "*", resourceType: "Document" as const }] };

type Paused = { requestId: string; request: { url: string } };

const withoutSpacing = (text: string): string => text.replace(/[\s-]+/g, "");

export class SecretAddresses {
  private watching: CDPSession | undefined;
  private readonly typed: { name: string; value: string }[] = [];

  constructor(
    private readonly page: Page,
    private readonly logger: Logger,
  ) {}

  get session(): CDPSession | undefined {
    return this.watching;
  }

  async keepOut(field: ElementHandle, value: string): Promise<void> {
    const name = await field.evaluate(SECRET_NAME);
    const plain = withoutSpacing(value);
    if (typeof name !== "string" || plain === "") return;
    this.typed.push({ name, value: plain });
    await this.watch();
  }

  async forget(): Promise<void> {
    await this.watching?.detach().catch(() => undefined);
    this.watching = undefined;
    this.typed.length = 0;
  }

  private async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = await this.page
      .context()
      .newCDPSession(this.page)
      .catch(() => undefined);
    this.watching?.on("Fetch.requestPaused", (paused) => void this.pass(paused));
    await this.watching?.send("Fetch.enable", DOCUMENTS);
  }

  private async pass({ requestId, request }: Paused): Promise<void> {
    const cleaned = this.withoutSecrets(request.url);
    const answer =
      cleaned === undefined
        ? this.watching?.send("Fetch.continueRequest", { requestId })
        : this.watching?.send("Fetch.fulfillRequest", {
            requestId,
            responseCode: SAME_REQUEST_ELSEWHERE,
            responseHeaders: [{ name: "Location", value: cleaned }],
          });
    await answer?.catch(() => undefined);
  }

  private withoutSecrets(address: string): string | undefined {
    if (!URL.canParse(address)) return undefined;
    const url = new URL(address);
    const fields = [...url.searchParams];
    const secret = fields.filter(([name, value]) => this.isTyped(name, value));
    if (secret.length === 0) return undefined;
    const names = secret.map(([name]) => name);
    this.logger.warn("took a secret out of an address", { names });
    const emptied = fields.map((field): [string, string] => [
      field[0],
      secret.includes(field) ? "" : field[1],
    ]);
    url.search = new URLSearchParams(emptied).toString();
    return url.href;
  }

  private isTyped(name: string, value: string): boolean {
    const plain = withoutSpacing(value);
    return this.typed.some(
      (typed) => typed.value === plain && (typed.name === name || plain.length >= DISTINCT_LENGTH),
    );
  }
}
