import type { Frame, Page } from "playwright";
import { OperationAbortedError } from "@desirepath/core";
import type { ExecStep } from "./Executor.js";
import type { Observation } from "./StateObserver.js";

/** The site asks for proof of a human. That is the user's to give: the run ends here, nothing is tried. */
export class HumanCheckError extends OperationAbortedError {
  constructor(where: string) {
    super(`the site asks for a human check (CAPTCHA): ${where}`);
    this.name = "HumanCheckError";
  }
}

const CHECK_URL =
  /captcha|challenges\.cloudflare\.com|cdn-cgi\/challenge|geetest|arkoselabs|_____tmd_____/i;
const CHECK_TEXT = new RegExp(
  [
    String.raw`(solve|complete|enter|type|lösen|eingeben)\b.{0,40}\bcaptcha`,
    String.raw`captcha\b.{0,40}\b(solve|enter|lösen|eingeben|abtippen)`,
    "security check",
    "sicherheits(abfrage|überprüfung|prüfung)",
    "(slide|press and hold|press & hold) to verify",
    "verify (that )?you are (a )?human",
    "are you a (robot|human)",
    "bist du ein mensch",
    "unusual traffic",
    String.raw`just a moment\.\.\.`,
  ].join("|"),
  "i",
);
const CHECK_CONTROL = /captcha|not a robot|kein roboter/i;
const CONTROL_ROLES = new Set(["button", "textbox", "slider"]);
/** Real pages are longer; a short page that talks about the check is the wall itself. */
const WALL_MAX_CHARS = 1_500;
/** Smaller widgets are an unanswered checkbox inside a normal page, which may still be read. */
const CHALLENGE_MIN_PX = 250;

/** Whether the whole page is a human check, judged by its address, text and controls. */
export function isHumanCheckPage(page: { url: string; title: string; text: string }): boolean {
  if (page.text.length >= WALL_MAX_CHARS) return false;
  return CHECK_URL.test(page.url) || CHECK_TEXT.test(`${page.title}\n${page.text}`);
}

function isWall({ page, candidates }: Observation): boolean {
  if (!page || page.text.length >= WALL_MAX_CHARS) return false;
  return (
    isHumanCheckPage(page) ||
    candidates.some((c) => CONTROL_ROLES.has(c.role) && CHECK_CONTROL.test(c.name))
  );
}

async function visibleBox(frame: Frame) {
  const element = await frame.frameElement();
  return (await element.isVisible()) ? await element.boundingBox() : null;
}

const checkFrames = (page: Page) =>
  page.frames().filter((f) => f !== page.mainFrame() && CHECK_URL.test(f.url()));

/** Boxes of the visible frames that belong to a human check. */
async function checkBoxes(page: Page) {
  const boxes = await Promise.all(checkFrames(page).map((f) => visibleBox(f).catch(() => null)));
  return boxes.filter((box) => box !== null);
}

/** Throws when the page is a human check or shows an open challenge on top. */
export async function stopAtHumanCheck(page: Page, observation: Observation): Promise<void> {
  if (isWall(observation)) throw new HumanCheckError(page.url().split("?")[0] ?? "");
  const open = (await checkBoxes(page)).some(
    (box) => box.width >= CHALLENGE_MIN_PX && box.height >= CHALLENGE_MIN_PX,
  );
  if (open) throw new HumanCheckError("a challenge is open on the page");
}

const POINT = /^xy=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;

function refuse(): never {
  throw new HumanCheckError("its control is not operated");
}

/** Throws when a control of this name, or in this frame, belongs to a human check. */
export function refuseCheckControl(page: Page, frame: Frame | undefined, name: string): void {
  if (CHECK_CONTROL.test(name)) refuse();
  for (let f: Frame | null = frame ?? null; f; f = f.parentFrame()) {
    if (f !== page.mainFrame() && CHECK_URL.test(f.url())) refuse();
  }
}

/** Throws when a step would operate a human check, e.g. tick "I'm not a robot". */
export async function refuseHumanCheck(
  page: Page,
  exec: ExecStep,
  frame: Frame | undefined,
): Promise<void> {
  if (!("locator" in exec)) return;
  refuseCheckControl(page, frame, exec.locator.startsWith("role=") ? exec.locator : "");
  const point = POINT.exec(exec.locator);
  if (!point) return;
  const [x, y] = [Number(point[1]), Number(point[2])];
  const hit = (await checkBoxes(page)).some(
    (b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height,
  );
  if (hit) refuse();
}
