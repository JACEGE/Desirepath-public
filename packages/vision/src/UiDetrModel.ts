import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as ort from "onnxruntime-node";
import { OperationAbortedError } from "@desirepath/core";
import type { DetectedBox, Detector } from "./Detector.js";
import { preprocess } from "./preprocess.js";
import { DEFAULT_THRESHOLD, postprocess } from "./postprocess.js";

export const MODEL_ENV = "DESIREPATH_UIDETR_MODEL";
export const DEFAULT_MODEL_PATH = join(
  homedir(),
  ".cache",
  "desirepath",
  "models",
  "ui-detr-1-576.onnx",
);
const FALLBACK_SIZE = 576;

export type UiDetrOptions = {
  /** Path to the ONNX export. Default: $DESIREPATH_UIDETR_MODEL or ~/.cache/desirepath/models/ui-detr-1-576.onnx */
  modelPath?: string;
  /** Confidence threshold, default 0.35. */
  threshold?: number;
};

type Loaded = { session: ort.InferenceSession; size: number; input: string };

/** Reads the {data, dims} of a float32 output tensor, validating rank and type. */
function floatOutput(
  outputs: ort.InferenceSession.OnnxValueMapType,
  name: string,
  lastDim: "any" | 4,
): { data: Float32Array; count: number } {
  const t = outputs[name];
  if (!t || !(t instanceof ort.Tensor)) throw new Error(`UI-DETR: missing output "${name}"`);
  const data = t.data;
  if (!(data instanceof Float32Array)) throw new Error(`UI-DETR: output "${name}" is not float32`);
  const [batch, count, last] = t.dims;
  if (t.dims.length !== 3 || batch !== 1 || count === undefined || last === undefined) {
    throw new Error(`UI-DETR: output "${name}" has shape [${t.dims}], expected [1,N,C]`);
  }
  if (lastDim === 4 && last !== 4) {
    throw new Error(`UI-DETR: output "${name}" has shape [${t.dims}], expected [1,N,4]`);
  }
  if (lastDim === "any" && last !== 1) {
    throw new Error(`UI-DETR: output "${name}" has ${last} classes, expected 1 (class-agnostic)`);
  }
  return { data, count };
}

export class UiDetrModel implements Detector {
  readonly modelPath: string;
  private readonly threshold: number;
  private loading: Promise<Loaded> | undefined;

  constructor(options: UiDetrOptions = {}) {
    this.modelPath = options.modelPath ?? process.env[MODEL_ENV] ?? DEFAULT_MODEL_PATH;
    this.threshold = options.threshold ?? DEFAULT_THRESHOLD;
  }

  /** Loads the session once (lazy, concurrent calls share the load). */
  private load(): Promise<Loaded> {
    this.loading ??= this.create().catch((e: unknown) => {
      this.loading = undefined;
      throw e;
    });
    return this.loading;
  }

  private async create(): Promise<Loaded> {
    if (!existsSync(this.modelPath)) {
      throw new Error(
        `UI-DETR ONNX model not found at ${this.modelPath}. Export it with ` +
          `packages/vision/scripts/export_onnx.py (see packages/vision/README.md), ` +
          `then place it there or set ${MODEL_ENV}.`,
      );
    }
    const session = await ort.InferenceSession.create(this.modelPath);
    const input = session.inputNames[0];
    if (input === undefined) throw new Error("UI-DETR: model has no inputs");
    const dim = session.inputMetadata.find((m) => m.name === input);
    const shape = dim && dim.isTensor ? dim.shape : [];
    const h = shape[2];
    const size = typeof h === "number" && h > 0 ? h : FALLBACK_SIZE;
    return { session, size, input };
  }

  async detect(png: Uint8Array, signal: AbortSignal): Promise<DetectedBox[]> {
    signal.throwIfAborted();
    const { session, size, input } = await this.load();
    const image = await preprocess(png, size);
    if (signal.aborted) throw new OperationAbortedError("UI-DETR detection aborted");
    const outputs = await session.run({
      [input]: new ort.Tensor("float32", image.tensor, [1, 3, size, size]),
    });
    if (signal.aborted) throw new OperationAbortedError("UI-DETR detection aborted");
    const dets = floatOutput(outputs, "dets", 4);
    const labels = floatOutput(outputs, "labels", "any");
    if (dets.count !== labels.count) {
      throw new Error(`UI-DETR: dets has ${dets.count} rows but labels has ${labels.count}`);
    }
    return postprocess(
      { dets: dets.data, logits: labels.data, width: image.width, height: image.height },
      this.threshold,
    );
  }
}
