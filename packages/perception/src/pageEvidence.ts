import { type PageEvidence, PageEvidenceSchema, type PageHandle } from "@desirepath/core";
import { z } from "zod";
import { EVIDENCE_SCRIPT, EVIDENCE_TEXT_CAP } from "./evidenceScript.js";
import { walkFrames } from "./frames.js";

const DocumentSchema = PageEvidenceSchema.extend({ alerts: z.string() });
type DocumentEvidence = z.infer<typeof DocumentSchema>;

/**
 * What the page and its visible frames say besides their controls; undefined while the page cannot
 * be evaluated (navigating).
 */
export async function collectEvidence(page: PageHandle): Promise<PageEvidence | undefined> {
  try {
    const [top, frames] = await Promise.all([
      page.evaluate(EVIDENCE_SCRIPT),
      walkFrames(page, async (f) => DocumentSchema.parse(await f.evaluate(EVIDENCE_SCRIPT))),
    ]);
    const main = DocumentSchema.parse(top);
    // A frame without text adds nothing, so one that only sometimes answers cannot change the digest.
    return combine(main, [main, ...frames.map((f) => f.value).filter((f) => f.alerts || f.text)]);
  } catch {
    return undefined;
  }
}

function combine(main: DocumentEvidence, documents: readonly DocumentEvidence[]): PageEvidence {
  const text = [...documents.map((d) => d.alerts), ...documents.map((d) => d.text)];
  const alerts = documents
    .map((d) => d.alerts)
    .filter(Boolean)
    .join(" ");
  const unavailable = documents.flatMap((d) => d.unavailable ?? []);
  const dialog = documents.find((d) => d.dialog)?.dialog;
  return {
    url: main.url,
    title: main.title,
    text: text.filter(Boolean).join(" ").slice(0, EVIDENCE_TEXT_CAP),
    digest: documents.map((d) => d.digest).join("."),
    ...(alerts === "" ? {} : { alerts }),
    ...(dialog === undefined ? {} : { dialog }),
    ...(unavailable.length === 0 ? {} : { unavailable }),
    ...(main.status === undefined ? {} : { status: main.status }),
  };
}
