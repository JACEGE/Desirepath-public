import { docsDeep } from "./docsDeep.js";
import { iframeEditor } from "./iframeEditor.js";
import { login } from "./login.js";
import { nestedWorkspace } from "./nestedWorkspace.js";
import { saucedemo } from "./saucedemo.js";
import { tables } from "./tables.js";
import { todomvc } from "./todomvc.js";
import { toolshop } from "./toolshop.js";
import type { Task } from "./types.js";
import { webForm } from "./webForm.js";

export const TASKS: readonly Task[] = [
  saucedemo,
  iframeEditor,
  nestedWorkspace,
  todomvc,
  toolshop,
  webForm,
  login,
  tables,
  docsDeep,
];
export type { CheckResult, Task, TaskContext } from "./types.js";
