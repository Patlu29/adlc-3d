#!/usr/bin/env node
// adlc-3d Code Mode as an MCP server, declared in the plugin's .mcp.json, so Claude runs a script with
// a tool call instead of a Bash command. It is a thin front for runner.mjs: the trust gate, the
// approval rules, the call budget and the isolation of the script are the runner's, unchanged.
//
// Off unless the user turns it on for a project: without <project>/.adlc/codemode.json it lists no
// tools (so it costs no context), and the runner refuses that file until the user has run `trust`
// in their own terminal. This server never offers trust.
//
// Tools, when on:
//   codemode_types        TypeScript declarations of every tool the scripts can call
//   run_script            runs a script; calls that change something are refused and named
//   run_script_approved   runs a kept script again with the approvals the user gave in chat.
//                         Keep it out of permission allow rules, so Claude Code asks every time.

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PROTOCOL_VERSION = "2025-06-18";
const SOURCE_LIMIT = 200_000;
let project = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const enabled = () => existsSync(join(project, ".adlc", "codemode.json"));
// Tests move the project, the trust record and the Claude Code config; only importing code can.
let testOptions = {};
export function setTestOptions({ project: dir, trustFile, claudeJson }) {
  if (dir) project = resolve(dir);
  testOptions = { trustFile, claudeJson };
}

const TOOLS = [
  {
    name: "codemode_types",
    description: "Code Mode: TypeScript declarations for every tool a script can call in this project (MCP servers and the tracker), marking those that need the user's approval. Read these before writing a script.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "run_script",
    description:
      "Code Mode: run one TypeScript script that calls tools as methods (await server.tool({...})), chaining and filtering results inside the script so only what it prints comes back. The script has no files, network, processes or environment. Calls that change something are refused and named; ask the user, then use run_script_approved.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "The TypeScript source. Top-level await is allowed; print results with console.log." },
        timeout_seconds: { type: "integer", minimum: 1, maximum: 600, description: "Default 120." },
        max_calls: { type: "integer", minimum: 1, maximum: 1000, description: "Default 200." },
      },
      required: ["source"],
      additionalProperties: false,
    },
  },
  {
    name: "run_script_approved",
    description:
      "Code Mode: run a script that run_script kept because it needed approval, allowing only the calls the user approved in chat by name (for example github.create_issue). Never use it without the user's approval in this conversation.",
    inputSchema: {
      type: "object",
      properties: {
        script_path: { type: "string", description: "The path run_script reported as kept." },
        approve: { type: "array", items: { type: "string" }, minItems: 1, description: "Approved calls as server.tool." },
        timeout_seconds: { type: "integer", minimum: 1, maximum: 600 },
        max_calls: { type: "integer", minimum: 1, maximum: 1000 },
      },
      required: ["script_path", "approve"],
      additionalProperties: false,
    },
  },
];

let runnerModule = null;
// The runner is loaded only when a tool is called, so an idle server stays small.
const runner = async () => (runnerModule ||= await import("./runner.mjs"));

// One call at a time: the runner keeps per-run state at module level.
let queue = Promise.resolve();
const serial = (fn) => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
};

async function runRunner(argv) {
  const { main } = await runner();
  let text = "";
  const code = await main([...argv, "--project", project], { ...testOptions, out: (s) => (text += s) });
  return { code, text: text.trim() || (code === 0 ? "(the script printed nothing)" : "(no output)") };
}

const limits = (args) => [...(args.timeout_seconds ? ["--timeout", String(Math.trunc(args.timeout_seconds))] : []), ...(args.max_calls ? ["--max-calls", String(Math.trunc(args.max_calls))] : [])];

export async function callTool(name, args = {}) {
  if (!enabled()) return { isError: true, text: "Code Mode is not turned on for this project: there is no .adlc/codemode.json." };
  if (name === "codemode_types") return runRunner(["types"]).then((r) => ({ isError: r.code !== 0, text: r.text }));
  if (name === "run_script") {
    if (typeof args.source !== "string" || !args.source.trim()) return { isError: true, text: "source must be the script's text" };
    if (args.source.length > SOURCE_LIMIT) return { isError: true, text: `the script is over ${SOURCE_LIMIT} characters` };
    const dir = join(project, ".adlc", "codemode");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `mcp-${Date.now()}-${randomBytes(4).toString("hex")}.ts`);
    writeFileSync(path, args.source, { mode: 0o600 });
    return runRunner(["run", path, "--stats", ...limits(args)]).then((r) => ({ isError: r.code !== 0, text: r.text }));
  }
  if (name === "run_script_approved") {
    const approve = Array.isArray(args.approve) ? args.approve : [];
    if (!approve.length || approve.some((a) => typeof a !== "string" || !/^[a-z][\w]*\.[\w.-]{1,100}$/.test(a))) return { isError: true, text: "approve must list calls as server.tool" };
    if (typeof args.script_path !== "string") return { isError: true, text: "script_path is needed" };
    // The runner itself refuses a script outside .adlc/codemode.
    return runRunner(["run", args.script_path, "--stats", "--approve", approve.join(","), ...limits(args)]).then((r) => ({ isError: r.code !== 0, text: r.text }));
  }
  return { isError: true, text: `no tool named ${name}` };
}

// ---------- MCP over stdio ----------

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handle(message) {
  const { id, method, params } = message;
  if (id === undefined || id === null) return; // A notification: nothing to answer.
  const reply = (result) => send({ jsonrpc: "2.0", id, result });
  const fail = (code, text) => send({ jsonrpc: "2.0", id, error: { code, message: text } });
  if (method === "initialize")
    return reply({
      protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "adlc-3d-codemode", version: "0.2.0" },
      instructions: "Code Mode runs a TypeScript script that calls this project's MCP tools in one step. Read codemode_types first.",
    });
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: enabled() ? TOOLS : [] });
  if (method === "tools/call") {
    try {
      const result = await serial(() => callTool(params?.name, params?.arguments || {}));
      return reply({ content: [{ type: "text", text: result.text }], isError: Boolean(result.isError) });
    } catch (error) {
      return reply({ content: [{ type: "text", text: `Code Mode: ${error.message}` }], isError: true });
    }
  }
  return fail(-32601, `method not found: ${method}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 5_000_000) process.exit(1);
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
        continue;
      }
      handle(message).catch(() => {});
    }
  });
  process.stdin.on("end", () => process.exit(0));
}
