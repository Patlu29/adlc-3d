// A minimal MCP client, enough for Code Mode: initialize, tools/list and tools/call, over stdio
// (newline-delimited JSON-RPC 2.0) or Streamable HTTP (JSON-RPC over POST, answered with JSON or a
// stream of server-sent events). No dependencies. It runs only in the trusted runner, so a server's
// credentials (its env or HTTP headers) never reach the generated script.

import { spawn } from "node:child_process";

const PROTOCOL_VERSION = "2025-06-18";
const REQUEST_TIMEOUT_MS = 60_000;
const RESPONSE_LIMIT = 10_000_000;
const INITIALIZE = { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "adlc-3d-codemode", version: "0.2.0" } };

export class McpError extends Error {}

// What a stdio server gets from the user's environment besides the variables its config sets: enough
// for npx, uvx and similar launchers to find their caches, and nothing that is usually a secret.
const PASS_ENV = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TEMP", "TMP", "SHELL", "TERM", "SystemRoot", "APPDATA", "LOCALAPPDATA", "USERPROFILE"];
const baseEnv = () => Object.fromEntries(PASS_ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));

async function listAll(request) {
  const tools = [];
  let cursor;
  for (let page = 0; page < 20; page += 1) {
    const result = await request("tools/list", cursor ? { cursor } : {});
    tools.push(...(result?.tools || []));
    if (!result?.nextCursor) break;
    cursor = result.nextCursor;
  }
  return tools;
}

export async function connectStdio(name, { command, args = [], env = {}, cwd, track = () => {} }) {
  // Its own process group, so closing it also stops anything it started (an npx wrapper, say).
  const child = spawn(command, args, { cwd, env: { ...baseEnv(), ...env }, stdio: ["pipe", "pipe", "pipe"], detached: true });
  track(child);
  let nextId = 1;
  const pending = new Map();
  let buffer = "";
  let stderr = "";
  let closed = false;

  const failAll = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  child.on("error", (error) => {
    closed = true;
    failAll(new McpError(`MCP server ${name} could not start: ${error.message}`));
  });
  child.on("exit", (code) => {
    closed = true;
    failAll(new McpError(`MCP server ${name} exited (${code})${stderr ? `: ${stderr.trim().split("\n").slice(-1)[0].slice(0, 200)}` : ""}`));
  });
  child.stderr.on("data", (d) => {
    stderr = (stderr + d).slice(-2000);
  });
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id == null || !pending.has(message.id)) continue;
      const { resolve, reject, timer } = pending.get(message.id);
      clearTimeout(timer);
      pending.delete(message.id);
      if (message.error) reject(new McpError(`${name}: ${message.error.message || "error"}`));
      else resolve(message.result);
    }
  });

  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new McpError(`MCP server ${name} is not running`));
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new McpError(`${name}: ${method} timed out`));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      send({ jsonrpc: "2.0", id, method, params });
    });

  await request("initialize", INITIALIZE);
  send({ jsonrpc: "2.0", method: "notifications/initialized" });

  return {
    name,
    pid: child.pid,
    listTools: () => listAll(request),
    callTool: (tool, args) => request("tools/call", { name: tool, arguments: args ?? {} }),
    close() {
      if (closed) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    },
  };
}

// ---------- Streamable HTTP ----------

// Reads a response body up to the limit, so a server cannot fill the runner's memory.
async function readLimited(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > RESPONSE_LIMIT) {
      await reader.cancel().catch(() => {});
      throw new McpError(`the response is over ${RESPONSE_LIMIT} bytes`);
    }
  }
  return text + decoder.decode();
}

// The JSON-RPC messages in a body of server-sent events: each event's data lines, joined.
export function sseMessages(text) {
  const out = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) continue;
    try {
      out.push(JSON.parse(data));
    } catch {
      // Not JSON: skip it.
    }
  }
  return out;
}

// headers arrive already expanded by the runner; they are sent, never printed or put in errors.
export async function connectHttp(name, { url, headers = {} }) {
  let sessionId = null;
  let protocol = null;
  let nextId = 1;
  let closed = false;

  const post = (message) =>
    fetch(url, {
      method: "POST",
      // A redirect could carry the credentials to another host, so none is followed.
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        ...headers,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(sessionId ? { "mcp-session-id": sessionId } : {}),
        ...(protocol ? { "mcp-protocol-version": protocol } : {}),
      },
      body: JSON.stringify(message),
    }).catch((error) => {
      throw new McpError(`${name}: ${error.name === "TimeoutError" ? `${message.method} timed out` : `could not reach the server (${error.cause?.code || error.message})`}`);
    });

  const request = async (method, params) => {
    if (closed) throw new McpError(`MCP server ${name} is closed`);
    const id = nextId++;
    const response = await post({ jsonrpc: "2.0", id, method, params });
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => {});
      throw new McpError(`${name}: the server refused the credentials (HTTP ${response.status}). Check the headers in the trusted config; OAuth sign-in is not supported yet`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new McpError(`${name}: ${method} failed with HTTP ${response.status}`);
    }
    if (method === "initialize") sessionId = response.headers.get("mcp-session-id") || null;
    const type = response.headers.get("content-type") || "";
    const text = await readLimited(response);
    let messages;
    if (type.includes("text/event-stream")) messages = sseMessages(text);
    else {
      try {
        const parsed = JSON.parse(text);
        messages = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        throw new McpError(`${name}: ${method} answered with something that is not JSON`);
      }
    }
    const reply = messages.find((m) => m && m.id === id && ("result" in m || "error" in m));
    if (!reply) throw new McpError(`${name}: no answer to ${method}`);
    if (reply.error) throw new McpError(`${name}: ${reply.error.message || "error"}`);
    return reply.result;
  };

  const init = await request("initialize", INITIALIZE);
  protocol = typeof init?.protocolVersion === "string" ? init.protocolVersion : PROTOCOL_VERSION;
  const note = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  await note.body?.cancel().catch(() => {});

  return {
    name,
    pid: null,
    listTools: () => listAll(request),
    callTool: (tool, args) => request("tools/call", { name: tool, arguments: args ?? {} }),
    close() {
      if (closed) return;
      closed = true;
      if (sessionId)
        fetch(url, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(5000), headers: { ...headers, "mcp-session-id": sessionId } })
          .then((r) => r.body?.cancel())
          .catch(() => {});
    },
  };
}
