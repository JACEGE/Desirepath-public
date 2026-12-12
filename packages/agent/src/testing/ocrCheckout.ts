import { PpOcrReader, type ReadText, type TextReader } from "@desirepath/vision";
import type { Action } from "@desirepath/core";
import type { ConfirmFn } from "../irreversible.js";

/** The real PP-OCR model; real-OCR tests skip when its files are not in the cache. */
export const realOcr = new PpOcrReader();
export const hasRealOcr = realOcr.available();

/** OCR stand-in that reads `text` in every box it is asked about. */
export function fakeReader(text: string, confidence = 0.97): TextReader & { calls: number } {
  const reader = {
    calls: 0,
    read: async (_png: Uint8Array, boxes: readonly unknown[]): Promise<ReadText[]> => {
      reader.calls += 1;
      return boxes.map(() => ({ text, confidence }));
    },
  };
  return reader;
}

/** A confirm callback that answers `answer` and keeps every action it was asked about. */
export function askingConfirm(answer: (a: Action) => boolean): ConfirmFn & { asked: Action[] } {
  const confirm = Object.assign(
    async (action: Action) => (confirm.asked.push(action), answer(action)),
    { asked: [] as Action[] },
  );
  return confirm;
}
