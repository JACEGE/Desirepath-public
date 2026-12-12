import { sameText } from "./checkHelpers.js";
import { fail, pass, type Task } from "./types.js";

const TEXT = "Hello from the benchmark";

export const iframeEditor: Task = {
  id: "iframe-editor",
  title: "Rich-text editor inside an iframe",
  site: "https://the-internet.herokuapp.com/iframe",
  startUrl: () => "https://the-internet.herokuapp.com/",
  goal: `open the iFrame example page and replace the text in the editor with: ${TEXT}`,
  variables: {},
  allow: /(?!)/, // nothing is irreversible here: no click is ever allowed
  async check(page) {
    // /tinymce serves the identical page (same heading and editor iframe); the home page links to it as "WYSIWYG Editor"
    if (!/\/(iframe|tinymce)$/.test(page.url())) return fail(`url is ${page.url()}`);
    const body = page.frameLocator("iframe").locator("body");
    const text = await body.innerText({ timeout: 5000 }).catch(() => "");
    return sameText(text, TEXT)
      ? pass("editor holds exactly the text")
      : fail(`editor: ${JSON.stringify(text)}`);
  },
};
