import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

let panel: vscode.WebviewPanel | undefined;
let selectedCode = "";
let selectedLanguage = "JavaScript";
let selectedStartLine = 1;
let activeThreadId: number | undefined;
let debugRequestInProgress = false;

export function activate(context: vscode.ExtensionContext): void {
  const openVisualizer = (editor?: vscode.TextEditor): void => {
    if (editor) {
      selectedCode = editor.selection.isEmpty
        ? editor.document.getText()
        : editor.document.getText(editor.selection);
      selectedStartLine = editor.selection.isEmpty ? 1 : editor.selection.start.line + 1;
      selectedLanguage = getDisplayLanguage(editor.document.languageId);
    }

    if (panel) {
      panel.reveal(vscode.ViewColumn.Beside);
      void panel.webview.postMessage({
        type: "source",
        code: selectedCode,
        language: selectedLanguage,
        startLine: selectedStartLine,
      });
      return;
    }

    panel = vscode.window.createWebviewPanel(
      "dataStructureAnimator.visualizer",
      "Data Structure Animator",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media"))],
      },
    );
    panel.webview.html = getWebviewContent(panel.webview, context.extensionPath);
    panel.webview.onDidReceiveMessage((message: unknown) => {
      if (asRecord(message)?.type === "ready") {
        void panel?.webview.postMessage({
          type: "source",
          code: selectedCode,
          language: selectedLanguage,
          startLine: selectedStartLine,
        });
        if (vscode.debug.activeDebugSession) {
          void sendCurrentDebugSnapshot(vscode.debug.activeDebugSession);
        } else {
          void panel?.webview.postMessage({
            type: "debugStatus",
            status: "No debugging detected",
            empty: true,
          });
        }
      } else {
        void handleWebviewMessage(message);
      }
    }, undefined, context.subscriptions);
    panel.onDidDispose(() => {
      panel = undefined;
    }, undefined, context.subscriptions);
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("dataStructureAnimator.open", () => {
      openVisualizer(vscode.window.activeTextEditor);
    }),
    vscode.commands.registerCommand("dataStructureAnimator.openSelection", () => {
      openVisualizer(vscode.window.activeTextEditor);
    }),
    vscode.debug.registerDebugAdapterTrackerFactory("*", {
      createDebugAdapterTracker(session) {
        return {
          onDidSendMessage(message) {
            const event = asRecord(message);
            if (event?.type !== "event") return;
            if (event.event === "stopped") {
              const body = asRecord(event.body);
              activeThreadId = typeof body?.threadId === "number" ? body.threadId : undefined;
              setTimeout(() => void sendCurrentDebugSnapshot(session), 60);
            } else if (event.event === "continued") {
              activeThreadId = undefined;
            }
          },
        };
      },
    }),
    vscode.debug.onDidTerminateDebugSession(() => {
      activeThreadId = undefined;
      debugRequestInProgress = false;
      void panel?.webview.postMessage({
        type: "debugStatus",
        status: "No debugging detected",
        empty: true,
      });
    }),
  );
}

export function deactivate(): void {
  panel?.dispose();
}

async function sendCurrentDebugSnapshot(session: vscode.DebugSession): Promise<void> {
  try {
    const snapshot = await readDebugSnapshot(session);
    if (snapshot) {
      if (snapshot.kind !== "snapshot") {
        await panel?.webview.postMessage({
          type: "debugStatus",
          status: snapshot.kind === "unsupportedStack"
            ? "C++ stack detected, but this debugger does not expose its elements"
            : "C++ queue detected, but this debugger does not expose its elements",
          empty: true,
        });
        return;
      }
      if (typeof snapshot.threadId === "number") activeThreadId = snapshot.threadId;
      await panel?.webview.postMessage({
        type: "structuresSnapshot",
        ...snapshot,
      });
    } else {
      await panel?.webview.postMessage({
        type: "debugStatus",
        status: "No watchable arrays, stacks, or queues detected",
        empty: true,
      });
    }
  } catch (error) {
    await panel?.webview.postMessage({
      type: "debugStatus",
      status: `Could not read debugger state: ${errorMessage(error)}`,
      empty: true,
    });
  } finally {
    debugRequestInProgress = false;
  }
}

async function readDebugSnapshot(
  session: vscode.DebugSession,
): Promise<StructuresSnapshot | UnsupportedStructureSnapshot | undefined> {
  const threadsResponse = asRecord(await session.customRequest("threads"));
  const threads = asRecordArray(threadsResponse?.threads);
  const thread = threads.find((item) => item.id === activeThreadId) ?? threads[0];
  if (typeof thread?.id !== "number") return undefined;
  activeThreadId = thread.id;

  const stackResponse = asRecord(await session.customRequest("stackTrace", {
    threadId: thread.id,
    startFrame: 0,
    levels: 1,
  }));
  const frame = asRecordArray(stackResponse?.stackFrames)[0];
  if (typeof frame?.id !== "number") return undefined;

  const scopesResponse = asRecord(await session.customRequest("scopes", { frameId: frame.id }));
  const scopes = asRecordArray(scopesResponse?.scopes);
  const locals = scopes.find((scope) => /local/i.test(String(scope.name ?? "")));
  if (typeof locals?.variablesReference !== "number") return undefined;

  const variablesResponse = asRecord(await session.customRequest("variables", {
    variablesReference: locals.variablesReference,
    start: 0,
    count: 100,
  }));
  const variables = asRecordArray(variablesResponse?.variables);
  const scalars: Record<string, number | string> = {};
  const sourceName = typeof asRecord(frame.source)?.name === "string"
    ? String(asRecord(frame.source)?.name)
    : "Debug session";
  const line = typeof frame.line === "number" ? frame.line : undefined;
  const structures: DataStructureSnapshot[] = [];
  let unsupportedStack = false;
  let unsupportedQueue = false;

  for (const variable of variables) {
    if (typeof variable.name !== "string" || typeof variable.value !== "string") continue;
    const numberValue = parseNumericValue(variable.value);
    scalars[variable.name] = numberValue ?? variable.value;
  }

  for (const variable of variables) {
    if (typeof variable.name !== "string" ||
        typeof variable.type !== "string" ||
        !/\bstack\s*</i.test(variable.type) ||
        typeof variable.variablesReference !== "number" ||
        variable.variablesReference <= 0) continue;

    const values = await readStackValues(session, variable.variablesReference);
    if (!values) {
      unsupportedStack = true;
      continue;
    }
    structures.push({
      kind: "stack",
      values,
      variableName: variable.name,
      variables: scalars,
      sourceName,
      line,
    });
  }

  for (const variable of variables) {
    if (typeof variable.name !== "string" ||
        typeof variable.type !== "string" ||
        !/\bqueue\s*</i.test(variable.type) ||
        typeof variable.variablesReference !== "number" ||
        variable.variablesReference <= 0) continue;

    const values = await readQueueValues(session, variable.variablesReference);
    if (!values) {
      unsupportedQueue = true;
      continue;
    }
    structures.push({
      kind: "queue",
      values,
      variableName: variable.name,
      variables: scalars,
      sourceName,
      line,
    });
  }

  for (const variable of variables) {
    if (typeof variable.name !== "string" || typeof variable.variablesReference !== "number" ||
        variable.variablesReference <= 0 ||
        (typeof variable.type === "string" && /\b(?:stack|queue)\s*</i.test(variable.type))) continue;
    const childrenResponse = asRecord(await session.customRequest("variables", {
      variablesReference: variable.variablesReference,
      start: 0,
      count: 100,
    }));
    const children = asRecordArray(childrenResponse?.variables);
    const indexedValues = children
      .map((child) => ({
        index: arrayIndex(child.name),
        value: typeof child.value === "string" ? parseNumericValue(child.value) : undefined,
      }))
      .filter((child): child is { index: number; value: number } =>
        child.index !== undefined && child.value !== undefined)
      .sort((left, right) => left.index - right.index);
    if (indexedValues.length < 2) continue;

    structures.push({
      kind: "array",
      values: indexedValues.slice(0, 100).map((child) => child.value),
      variableName: variable.name,
      variables: scalars,
      sourceName,
      line,
    });
  }
  if (structures.length > 0) {
    return { kind: "snapshot", structures, threadId: thread.id };
  }
  if (unsupportedQueue) return { kind: "unsupportedQueue" };
  return unsupportedStack ? { kind: "unsupportedStack" } : undefined;
}

async function readStackValues(
  session: vscode.DebugSession,
  stackReference: number,
): Promise<number[] | undefined> {
  const children = await readVariables(session, stackReference);
  const directValues = indexedNumericValues(children);
  if (directValues.length > 0) return directValues.reverse();

  const container = children.find((child) =>
    typeof child.name === "string" &&
    /^(?:c|_M_c|_My_container|__c|_Container|_M_impl)$/i.test(child.name) &&
    typeof child.variablesReference === "number" &&
    child.variablesReference > 0);
  if (!container || typeof container.variablesReference !== "number") return undefined;
  return readContainerValues(session, container.variablesReference, 0, true);
}

async function readQueueValues(
  session: vscode.DebugSession,
  queueReference: number,
): Promise<number[] | undefined> {
  const children = await readVariables(session, queueReference);
  const directValues = indexedNumericValues(children);
  if (directValues.length > 0) return directValues;

  const container = children.find((child) =>
    typeof child.name === "string" &&
    /^(?:c|_M_c|_My_container|__c|_Container|_M_impl)$/i.test(child.name) &&
    typeof child.variablesReference === "number" &&
    child.variablesReference > 0);
  if (!container || typeof container.variablesReference !== "number") return undefined;
  return readContainerValues(session, container.variablesReference, 0, false);
}

async function readContainerValues(
  session: vscode.DebugSession,
  reference: number,
  depth: number,
  reverseValues: boolean,
): Promise<number[] | undefined> {
  if (depth > 3) return undefined;
  const children = await readVariables(session, reference);
  const indexedValues = indexedNumericValues(children);
  if (indexedValues.length > 0) return reverseValues ? indexedValues.reverse() : indexedValues;
  if (children.length === 0) return [];

  for (const child of children) {
    if (typeof child.name !== "string" ||
        !/^(?:c|_M_c|_My_container|__c|_Container|_M_impl)$/i.test(child.name) ||
        typeof child.variablesReference !== "number" ||
        child.variablesReference <= 0) continue;
    const values = await readContainerValues(
      session,
      child.variablesReference,
      depth + 1,
      reverseValues,
    );
    if (values) return values;
  }
  return undefined;
}

async function readVariables(
  session: vscode.DebugSession,
  variablesReference: number,
): Promise<Record<string, unknown>[]> {
  const response = asRecord(await session.customRequest("variables", {
    variablesReference,
    start: 0,
    count: 100,
  }));
  return asRecordArray(response?.variables);
}

function indexedNumericValues(variables: Record<string, unknown>[]): number[] {
  return variables
    .map((variable) => ({
      index: arrayIndex(variable.name),
      value: typeof variable.value === "string" ? parseNumericValue(variable.value) : undefined,
    }))
    .filter((item): item is { index: number; value: number } =>
      item.index !== undefined && item.value !== undefined)
    .sort((left, right) => left.index - right.index)
    .map((item) => item.value);
}

async function handleWebviewMessage(message: unknown): Promise<void> {
  const request = asRecord(message);
  if (request?.type !== "step") return;
  const session = vscode.debug.activeDebugSession;
  if (!session) {
    await panel?.webview.postMessage({ type: "debugStatus", status: "Start or pause a debug session to trace your code" });
    return;
  }
  if (debugRequestInProgress) return;

  debugRequestInProgress = true;
  try {
    const threadsResponse = asRecord(await session.customRequest("threads"));
    const threads = asRecordArray(threadsResponse?.threads);
    const thread = threads.find((item) => item.id === activeThreadId) ?? threads[0];
    if (typeof thread?.id !== "number") {
      throw new Error("No active debugger thread was found");
    }
    activeThreadId = thread.id;
    await session.customRequest("next", { threadId: thread.id, singleThread: true });
  } catch (error) {
    debugRequestInProgress = false;
    await panel?.webview.postMessage({
      type: "debugStatus",
      status: `Could not step debugger: ${errorMessage(error)}`,
    });
  }
}

function getDisplayLanguage(languageId: string): string {
  switch (languageId) {
    case "python":
      return "Python";
    case "cpp":
    case "c":
      return "C++";
    default:
      return "JavaScript";
  }
}

function getWebviewContent(webview: vscode.Webview, extensionPath: string): string {
  const mediaPath = path.join(extensionPath, "media");
  const htmlPath = path.join(mediaPath, "visualizer.html");
  const nonce = randomBytes(16).toString("base64");
  const designCssUri = webview.asWebviewUri(
    vscode.Uri.file(path.join(mediaPath, "design.css")),
  ).toString();
  const functionalityJsUri = webview.asWebviewUri(
    vscode.Uri.file(path.join(mediaPath, "functionality.js")),
  ).toString();
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' ${webview.cspSource}; style-src 'unsafe-inline' ${webview.cspSource};">`;
  return fs.readFileSync(htmlPath, "utf8")
    .replace("<!-- WEBVIEW_CSP -->", cspMeta)
    .replaceAll("__NONCE__", nonce)
    .replaceAll('href="design.css"', `href="${designCssUri}"`)
    .replaceAll('src="functionality.js"', `src="${functionalityJsUri}"`);
}

interface DataStructureSnapshot {
  kind: "array" | "stack" | "queue";
  values: number[];
  variableName: string;
  variables: Record<string, number | string>;
  sourceName: string;
  line?: number;
}

interface StructuresSnapshot {
  kind: "snapshot";
  structures: DataStructureSnapshot[];
  threadId: number;
}

interface UnsupportedStructureSnapshot {
  kind: "unsupportedStack" | "unsupportedQueue";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : undefined;
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRecord).filter((item) => item !== undefined) : [];
}

function parseNumericValue(value: string): number | undefined {
  const normalized = value.trim().replace(/,$/, "");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return undefined;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function arrayIndex(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = /(?:^|\[)(\d+)\]?$/.exec(value);
  return match ? Number(match[1]) : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
