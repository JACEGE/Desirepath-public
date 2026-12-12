import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as ort from "onnxruntime-node";
import type { Box } from "@desirepath/core";
import { ctcDecode } from "./ctcDecode.js";
import { type Crop, REC_HEIGHT, prepareCrop } from "./prepareCrop.js";
import { sanitizeText } from "./sanitizeText.js";
import type { ReadText, TextReader } from "./TextReader.js";

export const OCR_MODEL_ENV = "DESIREPATH_OCR_MODEL";
export const OCR_DICT_ENV = "DESIREPATH_OCR_DICT";
const MODELS = join(homedir(), ".cache", "desirepath", "models");
export const DEFAULT_OCR_MODEL_PATH = join(MODELS, "ppocrv5-latin-rec.onnx");
export const DEFAULT_OCR_DICT_PATH = join(MODELS, "ppocrv5-latin-dict.txt");

/** The recognizer downsamples the width by this factor (one CTC step per 8 px). */
const STRIDE = 8;
/** Crops of similar width are batched together; more per batch wastes padding. */
const BATCH = 8;
/** Results below this mean character probability are noise, not text. */
const MIN_CONFIDENCE = 0.3;

export type PpOcrOptions = { modelPath?: string; dictPath?: string };

type Loaded = { session: ort.InferenceSession; dict: string[] };

/**
 * PP-OCRv5 latin recognizer (PaddleOCR, Apache-2.0; English, German and other Latin-script
 * languages) on onnxruntime. Reads one line of text per region, which is what a button or link is,
 * so there is no text detector. Loaded lazily on the first read.
 */
export class PpOcrReader implements TextReader {
  readonly modelPath: string;
  readonly dictPath: string;
  private loading: Promise<Loaded> | undefined;

  constructor(options: PpOcrOptions = {}) {
    this.modelPath = options.modelPath ?? process.env[OCR_MODEL_ENV] ?? DEFAULT_OCR_MODEL_PATH;
    this.dictPath = options.dictPath ?? process.env[OCR_DICT_ENV] ?? DEFAULT_OCR_DICT_PATH;
  }

  /** True when both files exist (the reader is usable). */
  available(): boolean {
    return existsSync(this.modelPath) && existsSync(this.dictPath);
  }

  async read(png: Uint8Array, boxes: readonly Box[], signal: AbortSignal): Promise<ReadText[]> {
    signal.throwIfAborted();
    const { session, dict } = await this.load();
    const crops = await Promise.all(boxes.map((b) => prepareCrop(png, b)));
    const results: ReadText[] = boxes.map(() => ({ text: "", confidence: 0 }));
    const order = crops
      .flatMap((c, i) => (c ? [{ c, i }] : []))
      .sort((a, b) => a.c.width - b.c.width);
    for (let at = 0; at < order.length; at += BATCH) {
      signal.throwIfAborted();
      const batch = order.slice(at, at + BATCH);
      const read = await this.recognize(
        session,
        dict,
        batch.map((b) => b.c),
      );
      batch.forEach(
        (b, k) => (results[b.i] = read[k] ?? results[b.i] ?? { text: "", confidence: 0 }),
      );
    }
    return results;
  }

  private load(): Promise<Loaded> {
    this.loading ??= this.create().catch((e: unknown) => {
      this.loading = undefined;
      throw e;
    });
    return this.loading;
  }

  private async create(): Promise<Loaded> {
    if (!this.available()) throw new Error(`OCR model not found at ${this.modelPath}`);
    const session = await ort.InferenceSession.create(this.modelPath);
    const dict = readFileSync(this.dictPath, "utf8")
      .split("\n")
      .filter((l) => l !== "");
    return { session, dict };
  }

  /** One padded batch -> text per crop. */
  private async recognize(
    session: ort.InferenceSession,
    dict: readonly string[],
    crops: readonly Crop[],
  ): Promise<ReadText[]> {
    const width = Math.max(...crops.map((c) => c.width));
    const plane = REC_HEIGHT * width;
    const input = new Float32Array(crops.length * 3 * plane);
    crops.forEach((crop, n) => {
      for (let ch = 0; ch < 3; ch++) {
        for (let y = 0; y < REC_HEIGHT; y++) {
          const from = (ch * REC_HEIGHT + y) * crop.width;
          input.set(
            crop.data.subarray(from, from + crop.width),
            n * 3 * plane + (ch * REC_HEIGHT + y) * width,
          );
        }
      }
    });
    const name = session.inputNames[0] ?? "x";
    const out = await session.run({
      [name]: new ort.Tensor("float32", input, [crops.length, 3, REC_HEIGHT, width]),
    });
    const tensor = out[session.outputNames[0] ?? ""];
    const data = tensor?.data;
    if (!tensor || !(data instanceof Float32Array) || tensor.dims.length !== 3) {
      throw new Error("OCR: unexpected recognizer output");
    }
    const [, steps = 0, classes = 0] = tensor.dims;
    return crops.map((crop, n) => {
      const own = Math.min(steps, Math.ceil(crop.width / STRIDE));
      const probs = data.subarray(n * steps * classes, n * steps * classes + own * classes);
      const { text, confidence } = ctcDecode(probs, own, classes, dict);
      const clean = sanitizeText(text);
      return confidence >= MIN_CONFIDENCE && clean !== ""
        ? { text: clean, confidence }
        : { text: "", confidence: 0 };
    });
  }
}
