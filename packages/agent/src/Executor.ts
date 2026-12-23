import type { Page } from "playwright";
import { ENTER_FRAME } from "@desirepath/perception";
import { type Limits, withLimits } from "./abort.js";
import { clickFast, revealForInput } from "./fastClick.js";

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

export type ExecResult =
  | { ok: true; durationMs: number }
  | { ok: false; error: string; durationMs: number };

/** Vision locators are `xy=cx,cy` (same format as the vision package; parsed locally to stay optional). */
const XY = /^xy=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;

/** Translates ExecSteps into Playwright calls. Never throws: failures come back as ok=false. */
export class Executor {
  constructor(private readonly page: Page) {}

  async execute(step: ExecStep, limits: Limits): Promise<ExecResult> {
    const started = performance.now();
    try {
      await withLimits(this.run(step, limits.timeoutMs), limits, step.kind);
      return { ok: true, durationMs: performance.now() - started };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: message, durationMs: performance.now() - started };
    }
  }

  private async run(step: ExecStep, timeout: number): Promise<void> {
    switch (step.kind) {
      case "goto":
        await this.page.goto(step.url, { timeout, waitUntil: "domcontentloaded" });
        return;
      case "back":
        await this.page.goBack({ timeout, waitUntil: "domcontentloaded" });
        return;
      default:
        await this.runElement(step, timeout);
    }
  }

  private async runElement(
    step: { kind: "click" | "fill" | "select" | "press"; locator: string; value?: string },
    timeout: number,
  ): Promise<void> {
    const point = XY.exec(step.locator);
    if (point) {
      await this.runAtPoint(step, { x: Number(point[1]), y: Number(point[2]) });
      return;
    }
    const target = this.page.locator(step.locator);
    if (step.kind === "click") {
      // The fast path cannot see what the parent document puts over a frame; Playwright can.
      return step.locator.includes(ENTER_FRAME)
        ? target.click({ timeout })
        : clickFast(target, timeout);
    }
    await revealForInput(target, timeout);
    if (step.kind === "fill") await target.fill(step.value ?? "", { timeout });
    else if (step.kind === "press") await target.press("Enter", { timeout });
    else await target.selectOption(step.value ?? "", { timeout });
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
