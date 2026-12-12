import type { Logger } from "@desirepath/decision";
import type { TextReader } from "@desirepath/vision";

export type LoadTextReaderOptions = {
  /** Recognizer ONNX path; default $DESIREPATH_OCR_MODEL or ~/.cache/desirepath/models/ppocrv5-latin-rec.onnx. */
  modelPath?: string;
  logger: Logger;
};

/**
 * Loads the optional OCR reader on demand. Undefined (with one warning) when the vision package or
 * the model files are missing: visual candidates then carry no text, exactly as before OCR existed.
 * The ONNX session itself is created lazily on the first read.
 */
export async function loadTextReader(
  options: LoadTextReaderOptions,
): Promise<TextReader | undefined> {
  try {
    const vision = await import("@desirepath/vision");
    const reader = new vision.PpOcrReader({ modelPath: options.modelPath });
    if (!reader.available()) {
      options.logger.warn(
        `OCR disabled: PP-OCR model not found at ${reader.modelPath} ` +
          `(run packages/vision/scripts/download-ocr-model.mjs, or set ${vision.OCR_MODEL_ENV})`,
      );
      return undefined;
    }
    return reader;
  } catch (error) {
    options.logger.warn("OCR disabled: could not load @desirepath/vision", {
      error: String(error),
    });
    return undefined;
  }
}
