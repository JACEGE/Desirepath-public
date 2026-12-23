/**
 * Request settings applied to BOTH Stagehand versions (never to desirepath), through the metered fetch.
 *
 * `thinking: disabled`: with the API's default thinking on, Stagehand 3.7.5 replays the conversation in a way
 * the API rejects for claude-haiku-5-5 ("Invalid `signature` in `thinking` block", every run failed after
 * 3-5 calls). Its AI SDK provider cannot send the field. This lowers Stagehand's tokens; the report says so.
 *
 * `disable_parallel_tool_use` is ON by default (BENCH_SH_SERIAL=0 turns it off): Stagehand 3.7.5 sends
 * several tool calls per turn on its own, and with parallel calls on the same input the typed text came out
 * garbled; with serial calls 24/24 checked runs passed against 20/24 without (docs/benchmark.md).
 */
export function stagehandBodyPatch(body: Record<string, unknown>): Record<string, unknown> {
  const patched: Record<string, unknown> = { ...body, thinking: { type: "disabled" } };
  const choice = body["tool_choice"] as { type?: string } | undefined;
  if (process.env["BENCH_SH_SERIAL"] !== "0" && choice?.type === "auto") {
    patched["tool_choice"] = { ...choice, disable_parallel_tool_use: true };
  }
  return patched;
}
