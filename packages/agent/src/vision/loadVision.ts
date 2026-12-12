import { existsSync } from "node:fs";
import type { Logger } from "@desirepath/decision";
import type { VisionPerceiver } from "@desirepath/vision";

export type LoadVisionOptions = {
  /** ONNX model path; default: $DESIREPATH_UIDETR_MODEL or ~/.cache/desirepath/models/ui-detr-1-576.onnx. */
  modelPath?: string;
  logger: Logger;
};

/**
 * Loads the optional vision package on demand. Returns undefined (with one warning) when the
 * package's native dependencies or the UI-DETR ONNX file are missing, so rung 4 is disabled
 * instead of crashing the run. The ONNX session itself is created lazily on the first detect().
 */
export async function loadVisionPerceiver(
  options: LoadVisionOptions,
): Promise<VisionPerceiver | undefined> {
  try {
    const vision = await import("@desirepath/vision");
    const model = new vision.UiDetrModel({ modelPath: options.modelPath });
    if (!existsSync(model.modelPath)) {
      options.logger.warn(
        `vision (rung 4) disabled: UI-DETR model not found at ${model.modelPath} ` +
          `(see packages/vision/README.md, or set ${vision.MODEL_ENV})`,
      );
      return undefined;
    }
    return new vision.VisionPerceiver(model);
  } catch (error) {
    options.logger.warn("vision (rung 4) disabled: could not load @desirepath/vision", {
      error: String(error),
    });
    return undefined;
  }
}
