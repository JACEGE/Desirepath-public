export type ArrivedBody = { text: string; complete: boolean };

export async function readArrived(response: Response): Promise<ArrivedBody> {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for await (const chunk of response.body ?? []) {
      text += decoder.decode(chunk as Uint8Array, { stream: true });
    }
    return { text: text + decoder.decode(), complete: true };
  } catch {
    return { text, complete: false };
  }
}
