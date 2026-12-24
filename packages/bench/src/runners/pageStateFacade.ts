import { asText } from "./facadeAgent.js";
import type { FacadeTools } from "./stagehandFacade.js";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const pageNow = (snapshot: string): string => `Page now:\n${snapshot}`;

export function withPageState(facade: FacadeTools): FacadeTools {
  const state = async (): Promise<string> =>
    pageNow(await facade.snapshot({}).catch((error: unknown) => messageOf(error)));

  const answered = async (action: Promise<unknown>): Promise<string> => {
    const result = await action.catch(async (error: unknown) => {
      throw new Error(`${messageOf(error)}\n\n${await state()}`, { cause: error });
    });
    return `${asText(result)}\n\n${await state()}`;
  };

  return {
    run: (code) => answered(facade.run(code)),
    runActions: (actions) => answered(facade.runActions(actions)),
    snapshot: (options) => facade.snapshot(options),
    screenshot: (options) => facade.screenshot(options),
  };
}
