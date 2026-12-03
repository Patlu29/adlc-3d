#!/usr/bin/env node
// adlc-3d Code Mode runner (prototype). The trusted half of Code Mode on the user's own machine.
//
// The model writes one TypeScript script that calls tools as typed methods (await demo.list_items({})).
// This runner holds the MCP server configuration and credentials, starts the servers it needs, and
// runs the script in a separate Node process with the permission model on (see host.mjs). Every
// call from the script comes back here, where the approval rules and a call budget apply. Only
// what the script prints reaches the conversation.
//
//   node codemode/runner.mjs trust [--project <dir>]     The user, in their own terminal
//   node codemode/runner.mjs types [--project <dir>]
//   node codemode/runner.mjs run <script.ts> [--project <dir>] [--approve server.tool,...]
//        [--timeout <s>] [--max-calls <n>] [--keep] [--stats]
//
// Configuration: <project>/.adlc/codemode.json. It sits in the repository, where anyone who can
// change the repository can change it, so it is used only after the user has approved its exact
// content with `trust`. Any later edit needs approval again.
//   { "servers": { "<name>": { "command": "node", "args": ["server.mjs"], "env": { "TOKEN": "$TOKEN" } } },
//     "readOnly": { "<name>": ["get*", "list*"] }, "requireApproval": { "<name>": ["get_secret"] } }

import { execFileSync, fork, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectStdio } from "./mcp-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TRACKER = join(HERE, "..", "tracker", "cli.mjs");
const OUTPUT_LIMIT = 50_000;
const MESSAGE_LIMIT = 1_000_000;
const STALE_MS = 24 * 60 * 60 * 1000;
const MIN_NODE = 25; // Node 22 and 24 do not keep the script off the network (DNS lookups pass)
// Read-only tools in any server's naming style. Everything else needs the user's approval unless
// the trusted config lists it under readOnly.
const DEFAULT_READ_ONLY = ["get*", "list*", "search*", "read*", "describe*", "view*", "show*", "find*", "count*", "fetch*"];
// The tracker commands a script may run without approval: they only read.
const TRACKER_READ = new Set(["board", "ready", "gate status", "release notes", "metrics", "sprint report"]);
const TRACKER_NEVER = new Set(["init", "config", "approvers", "secrets"]);
const RESERVED = new Set(["process", "console", "globalThis", "global", "require", "module", "exports", "import", "Object", "Function", "Promise", "JSON", "Array", "String", "Number", "Boolean", "Error", "Proxy", "Reflect", "Symbol", "Math", "Date", "URL", "fetch", "setTimeout", "setInterval", "queueMicrotask", "structuredClone", "tracker"]);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (!arg.startsWith("--")) positional.push(arg);
    else if (["keep", "stats"].includes(arg.slice(2))) flags[arg.slice(2)] = true;
    else flags[arg.slice(2)] = rest[++i];
  }
  return { command, flags, positional };
}

// ---------- trust ----------

// The trust record is in the user's real home folder, from the system's user database rather than
// HOME or XDG_CONFIG_HOME, so a command cannot point the runner at a record it wrote itself.
// Tests pass their own location through main(argv, { trustFile }), which only code that imports
// the runner can do.
let trustFileOverride = null;
const trustFile = () => trustFileOverride || join(userInfo().homedir, ".config", "adlc-3d", "codemode-trust.json");
const configPath = (project) => join(project, ".adlc", "codemode.json");
const hash = (text) => createHash("sha256").update(text).digest("hex");
// Environment keys that change which program runs or what it loads; a config may never set them.
const FORBIDDEN_ENV = /^(PATH|NODE_OPTIONS|NODE_PATH|LD_\w+|DYLD_\w+|PYTHONPATH|PYTHONSTARTUP|RUBYOPT|PERL5OPT|BASH_ENV|ENV|HOME)$/i;

// What trust covers: the config file and every file inside the project that a server's command or
// arguments name, so a change to a server script in the repository needs trust again.
function trustHash(project, text) {
  const config = JSON.parse(text);
  const parts = [text];
  for (const spec of Object.values(config.servers || {}))
    for (const part of [spec.command, ...(spec.args || [])]) {
      if (typeof part !== "string") continue;
      const path = resolve(project, part);
      if (!relative(project, path).startsWith("..") && existsSync(path) && statSync(path).isFile()) parts.push(`${part}\0${readFileSync(path, "utf8")}`);
    }
  return hash(parts.join("\0\0"));
}

function checkConfig(config) {
  for (const [name, spec] of Object.entries(config.servers || {})) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(name) || RESERVED.has(name)) throw new Error(`server name "${name}" must be lowercase letters, digits and _ and not a JavaScript global`);
    for (const key of Object.keys(spec.env || {})) if (FORBIDDEN_ENV.test(key)) throw new Error(`server ${name} may not set ${key}`);
  }
}

function readTrust() {
  try {
    return JSON.parse(readFileSync(trustFile(), "utf8"));
  } catch {
    return {};
  }
}

function loadConfig(project) {
  const path = configPath(project);
  if (!existsSync(path)) return { servers: {}, readOnly: {}, requireApproval: {} };
  const text = readFileSync(path, "utf8");
  if (readTrust()[realpathSync(project)] !== trustHash(realpathSync(project), text))
    throw new Error(`${path} is not trusted in its current form. The user reviews it and runs, in their own terminal: node "${join(HERE, "runner.mjs")}" trust --project "${project}"`);
  const config = JSON.parse(text);
  checkConfig(config);
  return { servers: config.servers || {}, readOnly: config.readOnly || {}, requireApproval: config.requireApproval || {} };
}

function cmdTrust(project) {
  const path = configPath(project);
  if (!existsSync(path)) throw new Error(`there is no ${path}`);
  const text = readFileSync(path, "utf8");
  const config = JSON.parse(text);
  checkConfig(config);
  process.stdout.write(`Trusting ${path}. It will run these commands on this machine:\n`);
  for (const [name, spec] of Object.entries(config.servers || {})) {
    process.stdout.write(`  ${name}: ${[spec.command, ...(spec.args || [])].join(" ")}\n`);
    for (const [key, value] of Object.entries(spec.env || {}))
      process.stdout.write(`      ${key} = ${typeof value === "string" && value.startsWith("$") ? `your ${value.slice(1)}` : JSON.stringify(value)}\n`);
  }
  for (const [name, patterns] of Object.entries(config.readOnly || {})) process.stdout.write(`  ${name}: tools allowed without approval: ${patterns.join(", ")}\n`);
  const trust = readTrust();
  trust[realpathSync(project)] = trustHash(realpathSync(project), text);
  mkdirSync(dirname(trustFile()), { recursive: true });
  writeFileSync(trustFile(), `${JSON.stringify(trust, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`Recorded in ${trustFile()}. Any change to the file, or to a server file in the project it names, needs trust again.\n`);
  return 0;
}

// ---------- approval ----------

const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i");
const matches = (patterns = [], tool) => patterns.some((p) => glob(p).test(tool));

// A tool name split into words: getOrCreateIssue, get_or_create_issue and get-or-create-issue all
// become get, or, create, issue.
const words = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const WRITE_WORD = /^(create|add|update|upsert|edit|modify|set|save|delete|remove|drop|clear|purge|archive|send|post|put|patch|write|insert|replace|merge|move|copy|upload|import|publish|deploy|release|close|open|reopen|run|execute|exec|approve|reject|assign|transition|reply|comment|invite|grant|revoke|reset|restore|commit|push|submit|schedule|cancel|start|stop|lock|unlock|enable|disable|install|uninstall|use)$/;

export function needsApproval(config, server, tool) {
  if (matches(config.requireApproval[server], tool)) return true;
  if (matches(config.readOnly[server], tool)) return false;
  // Free only when it starts like a read and no word in it is a write (get_or_create_user is a write).
  return !matches(DEFAULT_READ_ONLY, tool) || words(tool).some((w) => WRITE_WORD.test(w));
}

// tracker.run({ args }) is checked command by command: reads are free, writes need approval as
// tracker.<command>, and setup, settings, files and other projects are never available.
function trackerCommand(args) {
  if (!Array.isArray(args) || !args.length || args.some((a) => typeof a !== "string")) throw new Error("tracker.run needs { args: string[] }");
  if (args.some((a) => a === "--project" || a.startsWith("--project=") || a === "--file" || a.startsWith("--file=")))
    throw new Error("tracker.run may not pass --project or --file");
  const [first, second] = args;
  if (TRACKER_NEVER.has(first)) throw new Error(`tracker ${first} is for the user, not for scripts`);
  const name = second && !second.startsWith("-") && ["gate", "release", "sprint"].includes(first) ? `${first} ${second}` : first;
  // Read the flags the way the tracker does: a flag that is not a switch takes the next word as its
  // value, so ["metrics", "--text", "--print"] does not set --print.
  const TRACKER_SWITCHES = new Set(["dry-run", "force", "write", "remote", "staged", "help", "print"]);
  const switches = new Set();
  for (let i = 0; i < args.length; i += 1) {
    if (!args[i].startsWith("--")) continue;
    const flag = args[i].slice(2).split("=")[0];
    if (TRACKER_SWITCHES.has(flag)) switches.add(flag);
    else if (!args[i].includes("=")) i += 1;
  }
  const readOnly = TRACKER_READ.has(name) && (name !== "metrics" && name !== "sprint report" ? true : switches.has("print"));
  return { name, readOnly };
}

// ---------- servers and processes ----------

function serverEnv(env = {}) {
  return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, typeof v === "string" && v.startsWith("$") ? process.env[v.slice(1)] ?? "" : String(v)]));
}

const children = new Set();
// Kill a process and everything it started (an npx wrapper, for example): each child runs in its
// own process group.
function killTree(child) {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // Already gone.
    }
  }
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    for (const c of children) killTree(c);
    process.exit(130);
  });
process.on("exit", () => {
  for (const c of children) killTree(c);
});

function serverPool(project, config) {
  const live = new Map();
  return {
    names: ["tracker", ...Object.keys(config.servers)],
    async get(name) {
      if (!config.servers[name]) throw new Error(`no server named ${name} in .adlc/codemode.json`);
      if (!live.has(name)) {
        const spec = config.servers[name];
        live.set(name, connectStdio(name, { command: spec.command, args: spec.args, env: serverEnv(spec.env), cwd: project, track: (c) => children.add(c) }));
      }
      return live.get(name);
    },
    live,
    async closeAll() {
      for (const p of live.values()) (await p.catch(() => null))?.close();
    },
  };
}

function runTracker(project, args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [TRACKER, ...args], { cwd: project, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    let out = "";
    child.stdout.on("data", (d) => (out = (out + d).slice(-OUTPUT_LIMIT)));
    child.stderr.on("data", (d) => (out = (out + d).slice(-OUTPUT_LIMIT)));
    const timer = setTimeout(() => killTree(child), 120_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      children.delete(child);
      done({ code: code ?? 1, output: out.replace(/^ERROR: failed to copy trust settings.*\n/gm, "") });
    });
  });
}

function unwrap(result) {
  if (result?.isError) throw new Error((result.content || []).map((c) => c.text || "").join("\n") || "the tool reported an error");
  if (result?.structuredContent !== undefined) return result.structuredContent;
  const content = result?.content || [];
  if (content.length === 1 && content[0].type === "text") {
    try {
      return JSON.parse(content[0].text);
    } catch {
      return content[0].text;
    }
  }
  return content;
}

// ---------- types ----------

function tsType(schema = {}, indent = "  ") {
  if (Array.isArray(schema.enum)) return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "string") return "string";
  if (type === "number" || type === "integer") return "number";
  if (type === "boolean") return "boolean";
  if (type === "array") return `Array<${tsType(schema.items, indent)}>`;
  if (type === "object" || schema.properties) {
    const required = new Set(schema.required || []);
    const props = Object.entries(schema.properties || {}).map(([k, v]) => {
      const doc = v.description ? `${indent}  /** ${String(v.description).replace(/\*\//g, "")} */\n` : "";
      return `${doc}${indent}  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}${required.has(k) ? "" : "?"}: ${tsType(v, `${indent}  `)};`;
    });
    return props.length ? `{\n${props.join("\n")}\n${indent}}` : "Record<string, unknown>";
  }
  return "unknown";
}

async function cmdTypes(project) {
  const config = loadConfig(project);
  const pool = serverPool(project, config);
  const out = [
    "// Generated by the adlc-3d Code Mode runner. Each server is a global object; call tools as methods.",
    "// Calls marked NEEDS APPROVAL fail unless the user approved that tool for this run.",
    "",
    "declare const tracker: {",
    "  /** Runs the adlc-3d tracker in this project. Read commands (board, ready, gate status, release notes,",
    "   * metrics --print, sprint report --print) run freely; others NEED APPROVAL as tracker.<command>. */",
    "  run(args: { args: string[] }): Promise<{ code: number; output: string }>;",
    "};",
    "",
  ];
  try {
    for (const name of Object.keys(config.servers)) {
      const tools = await (await pool.get(name)).listTools();
      out.push(`declare const ${name}: {`);
      for (const tool of tools) {
        const approval = needsApproval(config, name, tool.name) ? " NEEDS APPROVAL." : "";
        const desc = String(tool.description || "").replace(/\*\//g, "").split("\n")[0];
        out.push(`  /** ${desc}${approval} */`);
        out.push(`  ${/^[A-Za-z_$][\w$]*$/.test(tool.name) ? tool.name : JSON.stringify(tool.name)}(args: ${tsType(tool.inputSchema, "  ")}): Promise<any>;`);
      }
      out.push("};", "");
    }
  } finally {
    await pool.closeAll();
  }
  process.stdout.write(out.join("\n"));
  return 0;
}

// ---------- run ----------

const rss = (pid) => {
  try {
    return Number(execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).trim()) * 1024;
  } catch {
    return 0;
  }
};
const mb = (bytes) => (bytes ? `${Math.round(bytes / 1024 / 1024)} MB` : "unknown");

function removeStale(dir) {
  for (const name of readdirSync(dir)) {
    if (!/\.(ts|mts|js|mjs)$/.test(name)) continue;
    const path = join(dir, name);
    try {
      if (statSync(path).isFile() && Date.now() - statSync(path).mtimeMs > STALE_MS) rmSync(path, { force: true });
    } catch {
      // Gone already.
    }
  }
}

const isCall = (m) =>
  m && m.type === "call" && Number.isSafeInteger(m.id) && typeof m.server === "string" && typeof m.tool === "string" && /^[\w.-]{1,100}$/.test(m.tool) && (m.args === undefined || (typeof m.args === "object" && m.args !== null));

async function cmdRun(project, scriptArg, flags) {
  if (!scriptArg) throw new Error("run needs a script path");
  const codemodeDir = join(project, ".adlc", "codemode");
  if (!existsSync(codemodeDir)) throw new Error(`scripts must be in ${codemodeDir}`);
  const script = realpathSync(resolve(scriptArg));
  const rel = relative(realpathSync(codemodeDir), script);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`scripts must be in ${codemodeDir}`);
  removeStale(codemodeDir);
  const config = loadConfig(project);
  const pool = serverPool(project, config);
  const approved = new Set(String(flags.approve || "").split(",").map((s) => s.trim()).filter(Boolean));
  const maxCalls = Number(flags["max-calls"] || 200);
  const timeoutMs = Number(flags.timeout || 120) * 1000;
  const host = realpathSync(join(HERE, "host.mjs"));
  const log = [];
  const done = [];
  let calls = 0;
  let messages = 0;
  let peakHost = 0;
  let output = "";
  let errors = "";
  let needed = null;

  const child = fork(host, [script, JSON.stringify(pool.names)], {
    // A small heap also bounds how large a message the script can build.
    execArgv: ["--permission", `--allow-fs-read=${host}`, `--allow-fs-read=${script}`, "--max-old-space-size=128", "--disable-warning=ExperimentalWarning"],
    env: {},
    cwd: dirname(script),
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  children.add(child);
  child.stdout.on("data", (d) => {
    if (output.length <= OUTPUT_LIMIT) output += d;
  });
  child.stderr.on("data", (d) => {
    errors = (errors + d).slice(-4000);
  });
  const sampler = setInterval(() => {
    peakHost = Math.max(peakHost, rss(child.pid));
  }, 200);

  let outcome = "done";
  const stop = (why) => {
    outcome = why;
    killTree(child);
  };
  child.on("message", async (message) => {
    messages += 1;
    // Every message counts, and none may be huge or oddly shaped.
    if (messages > maxCalls * 2 + 10) return stop("stopped: too many messages");
    if (JSON.stringify(message).length > MESSAGE_LIMIT) return stop(`stopped: a message over ${MESSAGE_LIMIT} bytes`);
    // Measured here with ps, not taken from the script, which could report anything.
    if (message?.type === "done") {
      peakHost = Math.max(peakHost, rss(child.pid));
      if (child.connected) child.send({ type: "bye" });
      return;
    }
    if (message?.type === "failed") {
      outcome = "failed";
      errors = String(message.error).slice(0, 4000);
      return;
    }
    if (!isCall(message)) return stop("stopped: a malformed message");
    const { id, server, tool, args = {} } = message;
    const reply = (ok, value) => child.connected && child.send(ok ? { id, ok, value } : { id, ok, error: String(value) });
    calls += 1;
    if (calls > maxCalls) return reply(false, `call budget of ${maxCalls} reached`);
    if (!pool.names.includes(server)) return reply(false, `no server named ${server}`);
    let approvalName = `${server}.${tool}`;
    const isTracker = server === "tracker";
    try {
      if (isTracker) {
        if (tool !== "run") throw new Error("the tracker binding has only run({ args })");
        const command = trackerCommand(args.args);
        approvalName = command.readOnly ? "" : `tracker.${command.name.replace(" ", "_")}`;
      } else if (!needsApproval(config, server, tool)) approvalName = "";
    } catch (error) {
      return reply(false, error.message);
    }
    if (approvalName && !approved.has(approvalName)) {
      needed ||= approvalName;
      log.push(`${server}.${tool}: refused, needs approval as ${approvalName}`);
      return reply(false, `${approvalName} changes something and needs the user's approval. Ask the user, then run the same script again with --approve ${approvalName}`);
    }
    const started = Date.now();
    try {
      const value = isTracker ? await runTracker(project, args.args) : unwrap(await (await pool.get(server)).callTool(tool, args));
      log.push(`${server}.${tool}: ok in ${Date.now() - started} ms`);
      if (approvalName) done.push(approvalName);
      reply(true, value);
    } catch (error) {
      log.push(`${server}.${tool}: ${error.message}`);
      reply(false, error.message);
    }
  });

  const exitCode = await new Promise((resolveExit) => {
    const timer = setTimeout(() => stop("timed out"), timeoutMs);
    child.on("exit", (code) => {
      clearTimeout(timer);
      children.delete(child);
      resolveExit(code);
    });
  });
  clearInterval(sampler);
  const serverMemory = [];
  for (const [name, p] of pool.live) {
    const client = await p.catch(() => null);
    if (client) serverMemory.push(`${name} ${mb(rss(client.pid))}`);
  }
  await pool.closeAll();
  for (const c of children) killTree(c);
  // A script waiting for approval is kept, so it can run again unchanged once the user approves.
  if (!flags.keep && !needed) rmSync(script, { force: true });

  process.stdout.write(output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n[output cut at ${OUTPUT_LIMIT} characters]\n` : output);
  if (outcome !== "done" || exitCode !== 0) process.stdout.write(`\nScript ${outcome === "done" ? `exited with ${exitCode}` : outcome}.\n${errors.trim()}\n`);
  if (needed) {
    process.stdout.write(`\nThe script was kept at ${script} for another run once the user approves ${needed}.\n`);
    if (done.length) process.stdout.write(`These approved changes already ran and would run again: ${done.join(", ")}\n`);
  }
  if (flags.stats)
    process.stdout.write(`\n[code mode] ${calls} call(s); script process ${mb(peakHost)} (measured by ps; unknown inside a sandbox that hides processes); runner ${mb(process.memoryUsage().rss)}${serverMemory.length ? `; servers ${serverMemory.join(", ")}` : ""}\n${log.map((l) => `  ${l}`).join("\n")}\n`);
  return outcome === "done" && exitCode === 0 && !needed ? 0 : 1;
}

export async function main(argv, { trustFile: overrideTrust } = {}) {
  trustFileOverride = overrideTrust || null;
  const { command, flags, positional } = parseArgs(argv);
  const project = resolve(flags.project || process.cwd());
  try {
    if (Number(process.versions.node.split(".")[0]) < MIN_NODE)
      throw new Error(`Code Mode needs Node ${MIN_NODE} or later, where the permission model also keeps scripts off the network (this is ${process.version})`);
    if (command === "trust") return cmdTrust(project);
    if (command === "types") return await cmdTypes(project);
    if (command === "run") return await cmdRun(project, positional[0], flags);
    process.stdout.write("usage: runner.mjs trust | types | run <script.ts> [--approve server.tool,...] [--timeout s] [--max-calls n] [--keep] [--stats]\n");
    return 1;
  } catch (error) {
    process.stdout.write(`Code Mode: ${error.message}\n`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
