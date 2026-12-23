/**
 * Page text inside a sentence of ours. The tags mark it as data for a model, wherever the sentence
 * ends up (history, stuck step, script result), and cannot be closed from inside.
 */
export function pageText(text: string, max: number): string {
  const plain = text.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  return `<page>${plain.length > max ? `${plain.slice(0, max)}...` : plain}</page>`;
}
