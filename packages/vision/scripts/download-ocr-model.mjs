// Downloads the PP-OCRv5 latin text recognizer used to read the text of visual candidates
// (docs/decisions/009-ocr-visual-text.md) into ~/.cache/desirepath/models/. Run: node download-ocr-model.mjs
//
// Source: PaddleOCR PP-OCRv5 `latin_PP-OCRv5_mobile_rec` (Apache-2.0, PaddlePaddle), converted to ONNX by
// https://huggingface.co/monkt/paddleocr-onnx (Apache-2.0), pinned to one commit and checked by sha256.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const REVISION = "7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65";
const BASE = `https://huggingface.co/monkt/paddleocr-onnx/resolve/${REVISION}/languages/latin`;
const FILES = [
  {
    url: `${BASE}/rec.onnx`,
    name: "ppocrv5-latin-rec.onnx",
    sha256: "614ffc2d6d3902d360fad7f1b0dd455ee45e877069d14c4e51a99dc4ef144409",
  },
  {
    url: `${BASE}/dict.txt`,
    name: "ppocrv5-latin-dict.txt",
    sha256: "3c0a8a79b612653c25f765271714f71281e4e955962c153e272b7b8c1d2b13ff",
  },
];

const dir = process.env.DESIREPATH_MODEL_DIR ?? join(homedir(), ".cache", "desirepath", "models");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
mkdirSync(dir, { recursive: true });

for (const file of FILES) {
  const target = join(dir, file.name);
  if (existsSync(target) && sha256(readFileSync(target)) === file.sha256) {
    console.log(`ok       ${target}`);
    continue;
  }
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`${file.url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== file.sha256) throw new Error(`${file.name}: sha256 ${got}, expected ${file.sha256}`);
  writeFileSync(`${target}.part`, bytes);
  renameSync(`${target}.part`, target);
  console.log(`download ${target} (${bytes.length} bytes)`);
}
