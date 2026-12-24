export function stagehand375BodyPatch(body: Record<string, unknown>): Record<string, unknown> {
  const patched: Record<string, unknown> = { ...body, thinking: { type: "disabled" } };
  const choice = body["tool_choice"] as { type?: string } | undefined;
  if (process.env["BENCH_SH_SERIAL"] !== "0" && choice?.type === "auto") {
    patched["tool_choice"] = { ...choice, disable_parallel_tool_use: true };
  }
  return patched;
}
