import type { Page } from "playwright";
import { ENTER_FRAME } from "@desirepath/perception";
import { type Limits, withLimits } from "./abort.js";
import { ActionError } from "./ActionError.js";
import { awaitTakenForm } from "./awaitTakenForm.js";
import { chooseOption } from "./chooseOption.js";
import { clickFast, revealForInput } from "./fastClick.js";
import { fillField } from "./fillField.js";
import { type Target, resolveTarget } from "./resolveTarget.js";
import type { SecretAddresses } from "./SecretAddresses.js";
import type { StartPage } from "./StartPage.js";
import { ValueMask } from "./script/ValueMask.js";

/** An action with its real (resolved) value, ready to run. Never persisted. */
export type ExecStep =
  | {
      kind: "click" | "fill" | "select" | "press";
      locator: string;
      value?: string;
      /** Candidate id of the element in the latest perception, which tagged it in the page. */
      elementId?: string;
    }
  | { kind: "goto"; url: string }
  | { kind: "back" };

type ElementStep = Extract<ExecStep, { locator: string }>;

export type ExecResult =
  | { ok: true; durationMs: number }
  /** `why` = the reason in words a model may read; `error` may quote what was typed. */
  | { ok: false; error: string; why?: string; durationMs: number };

/** Vision locators are `xy=cx,cy` (same format as the vision package; parsed locally to stay optional). */
const XY = /^xy=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;

/** Translates ExecSteps into Playwright calls. Never throws: failures come back as ok=false. */
export class Executor {
  constructor(
    private readonly page: Page,
    /** Hides variable values in what the page says about a failure. */
    private readonly mask = new ValueMask({}),
    /** Keeps the back button within the run. */
    private readonly start?: Pick<StartPage, "refusal">,
    private readonly secrets?: SecretAddresses,
  ) {}

  async execute(step: ExecStep, limits: Limits): Promise<ExecResult> {
    const started = performance.now();
    try {
      await withLimits(this.run(step, limits), limits, step.kind);
      return { ok: true, durationMs: performance.now() - started };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const why = error instanceof ActionError ? { why: this.mask.text(message) } : {};
      return { ok: false, error: message, ...why, durationMs: performance.now() - started };
    }
  }

  private async run(step: ExecStep, limits: Limits): Promise<void> {
    const timeout = limits.timeoutMs;
    switch (step.kind) {
      case "goto":
        await this.page.goto(step.url, { timeout, waitUntil: "domcontentloaded" });
        return;
      case "back": {
        const refusal = await this.start?.refusal();
        if (refusal !== undefined) throw new ActionError(refusal);
        await this.page.goBack({ timeout, waitUntil: "domcontentloaded" });
        return;
      }
      default:
        await this.runElement(step, limits);
    }
  }

  private async runElement(step: ElementStep, limits: Limits): Promise<void> {
    const point = XY.exec(step.locator);
    if (point) {
      await this.runAtPoint(step, { x: Number(point[1]), y: Number(point[2]) });
      return;
    }
    const { target, timeout } = await this.whenTaken(step, limits);
    if (step.kind === "click") {
      return clickFast(target, timeout, { framed: step.locator.includes(ENTER_FRAME) });
    }
    await revealForInput(target, timeout);
    const value = step.value ?? "";
    if (step.kind === "press") await target.press("Enter", { timeout });
    else if (step.kind === "select") {
      await chooseOption(await target.elementHandle({ timeout }), value, timeout);
    } else {
      const field = await target.elementHandle({ timeout });
      await this.secrets?.keepOut(field, value);
      await fillField(field, value, timeout);
    }
  }

  private async whenTaken(step: ElementStep, limits: Limits): Promise<Target> {
    const found = await resolveTarget(this.page, step, limits);
    const session = this.secrets?.session;
    if (!session) return found;
    const waited = await awaitTakenForm(session, { ...found, kind: step.kind }, limits);
    if (waited === 0) return found;
    const left = { ...limits, timeoutMs: limits.timeoutMs - waited };
    return resolveTarget(this.page, step, left);
  }

  private async runAtPoint(
    step: { kind: "click" | "fill" | "select" | "press"; value?: string },
    point: { x: number; y: number },
  ): Promise<void> {
    await this.page.mouse.click(point.x, point.y);
    if (step.kind === "fill") await this.page.keyboard.insertText(step.value ?? "");
    else if (step.kind === "press") throw new Error("press is not supported for vision targets");
    else if (step.kind === "select") throw new Error("select is not supported for vision targets");
  }
}
